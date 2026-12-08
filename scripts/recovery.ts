import "./env";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Client } from "pg";
import { z } from "zod";

const sha256 = z.string().regex(/^[a-f0-9]{64}$/i);
const fileEntry = z.object({
  key: z.string().regex(/^(?:[0-9a-f]{16}-[\w.\-一-龥]+|(?:public|[0-9a-f-]{36})\/[0-9a-f-]{36})$/i),
  sha256,
});
const manifestSchema = z.object({
  format: z.literal(1),
  snapshotAt: z.string().datetime(),
  dumpSha256: sha256,
  files: z.array(fileEntry),
  unavailableFiles: z.number().int().nonnegative(),
});
type FileEntry = z.infer<typeof fileEntry>;

function connection(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`请配置 ${name}`);
  const url = new URL(value);
  if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.username || url.pathname.length < 2) {
    throw new Error(`${name} 需要 PostgreSQL 连接 URL，含用户名和数据库名`);
  }
  if (["database", "dbname", "user", "service", "host", "hostaddr", "port"].some(key => url.searchParams.has(key))) {
    throw new Error(`${name} 的连接目标和用户名须写在 URL 主体中`);
  }
  return url;
}

function identifier(name: string) {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(name)) throw new Error("数据库和角色名须使用小写字母、数字及下划线");
  return `"${name}"`;
}

// Docker Compose 的数据库容器同时提供同版本客户端，文件经标准流在宿主机保存。
async function pgTool(binary: string, args: string[], url: URL, files: { input?: string; output?: string } = {}) {
  const safeUrl = new URL(url);
  const password = safeUrl.searchParams.get("password") ?? (url.password ? decodeURIComponent(url.password) : process.env.PGPASSWORD);
  safeUrl.password = "";
  safeUrl.searchParams.delete("password");
  const container = process.env.PG_TOOLS_CONTAINER;
  const prefix = container ? ["exec", "-i", ...(password ? ["--env", "PGPASSWORD"] : []), container, binary] : [];
  const program = container ? "docker" : process.env.PG_BIN_DIR
    ? path.join(process.env.PG_BIN_DIR, binary + (process.platform === "win32" ? ".exe" : "")) : binary;
  const child = spawn(program, [...prefix, "--no-password", `--dbname=${safeUrl.href}`, ...args], {
    env: { ...process.env, ...(password ? { PGPASSWORD: password } : {}) },
    stdio: [files.input ? "pipe" : "ignore", files.output ? "pipe" : "inherit", "inherit"],
  });
  const finished = new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => code === 0 ? resolve() : reject(new Error(`${binary} 执行失败（${code ?? "进程被终止"}）`)));
  });
  const pipes = [
    ...(files.input ? [pipeline(createReadStream(files.input), child.stdin!)] : []),
    ...(files.output ? [pipeline(child.stdout!, createWriteStream(files.output, { flags: "wx", mode: 0o600 }))] : []),
  ];
  try {
    await Promise.all([finished, ...pipes]);
  } catch (error) {
    child.kill();
    await Promise.allSettled([finished, ...pipes]);
    throw error;
  }
}

async function fileHash(file: string) {
  const digest = createHash("sha256");
  for await (const data of createReadStream(file)) digest.update(data);
  return digest.digest("hex");
}

async function original(root: string, entry: FileEntry) {
  if (!fileEntry.safeParse(entry).success) throw new Error("资料原文件路径或校验值无效");
  const filename = await fs.realpath(path.join(root, entry.key));
  const relative = path.relative(root, filename);
  if (!relative || relative.startsWith(".." + path.sep) || relative === ".." || path.isAbsolute(relative)) {
    throw new Error("资料原文件位于上传目录之外");
  }
  const bytes = await fs.readFile(filename);
  if (createHash("sha256").update(bytes).digest("hex") !== entry.sha256.toLowerCase()) {
    throw new Error(`资料原文件 SHA-256 校验失败：${entry.key}`);
  }
  return bytes;
}

async function writeOriginal(root: string, key: string, bytes: Buffer) {
  const target = path.join(root, key);
  await fs.mkdir(path.dirname(target), { recursive: true, mode: 0o700 });
  await fs.writeFile(target, bytes, { flag: "wx", mode: 0o600 });
}

async function backup(directory: string) {
  const url = connection("DATABASE_URL");
  const client = new Client({ connectionString: url.href });
  await fs.mkdir(directory, { mode: 0o700 });
  try {
    await client.connect();
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows: [snapshot] } = await client.query<{ id: string; time: Date }>(
      "SELECT pg_export_snapshot() AS id, now() AS time",
    );
    const versions = await client.query<FileEntry & { status: string }>(
      `SELECT storage_path AS key, sha256, status FROM material_versions
        WHERE storage_path IS NOT NULL ORDER BY storage_path`,
    );
    if (versions.rows.some(row => row.status === "processing")) {
      throw new Error("有资料仍在处理，请确认处理结束后重新备份到新目录");
    }
    const uploads = await fs.realpath(process.env.UPLOAD_DIR ?? "./storage/uploads").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return path.resolve(process.env.UPLOAD_DIR ?? "./storage/uploads");
      throw error;
    });
    const files = new Map<string, FileEntry>();
    let unavailableFiles = 0;
    for (const { key, sha256, status } of versions.rows) {
      const entry = { key, sha256 };
      if (files.get(key)?.sha256 === sha256) continue;
      const bytes = await original(uploads, entry).catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT" && status === "failed") return null;
        throw error;
      });
      if (!bytes) {
        unavailableFiles++;
        continue;
      }
      await writeOriginal(path.join(directory, "uploads"), key, bytes);
      files.set(key, entry);
    }
    const dump = path.join(directory, "db.dump");
    await pgTool("pg_dump", ["--format=custom", `--snapshot=${snapshot.id}`], url, { output: dump });
    await client.query("COMMIT");
    const manifest = {
      format: 1, snapshotAt: snapshot.time.toISOString(),
      dumpSha256: await fileHash(dump), files: [...files.values()], unavailableFiles,
    };
    await fs.writeFile(path.join(directory, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n", {
      flag: "wx", mode: 0o600,
    });
    console.log(`备份完成，已保存数据库和 ${files.size} 个原文件。快照时间 ${manifest.snapshotAt}`);
    if (unavailableFiles) console.log(`另有 ${unavailableFiles} 个失败版本原本就没有原文件，保留其数据库记录。`);
  } finally {
    await client.end();
  }
}

async function restore(directory: string, newUploads: string) {
  const target = connection("RECOVERY_DATABASE_URL");
  const dbName = decodeURIComponent(target.pathname.slice(1));
  const role = decodeURIComponent(connection("APP_DATABASE_URL").username);
  const database = identifier(dbName);
  const appRole = identifier(role);
  const manifest = manifestSchema.parse(JSON.parse(await fs.readFile(path.join(directory, "manifest.json"), "utf8")));
  const dump = path.join(directory, "db.dump");
  if (await fileHash(dump) !== manifest.dumpSha256.toLowerCase()) throw new Error("数据库备份的 SHA-256 校验失败");
  if (new Set(manifest.files.map(entry => entry.key)).size !== manifest.files.length) {
    throw new Error("备份清单中存在重复文件");
  }
  const uploads = manifest.files.length ? await fs.realpath(path.join(directory, "uploads")) : "";
  const admin = new URL(target);
  admin.pathname = "/postgres";
  const client = new Client({ connectionString: admin.href });
  try {
    await client.connect();
    const existing = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    if (existing.rowCount) throw new Error("恢复目标库已存在，请指定新的数据库名");
    const runtime = await client.query(
      `SELECT 1 FROM pg_roles
        WHERE rolname = $1 AND rolcanlogin AND NOT rolsuper AND NOT rolbypassrls AND rolname <> current_user`, [role],
    );
    if (!runtime.rowCount) throw new Error("请先在目标集群配置受限的应用登录角色");
    await fs.mkdir(newUploads, { mode: 0o700 });
    for (const entry of manifest.files) await writeOriginal(newUploads, entry.key, await original(uploads, entry));
    await client.query(`CREATE DATABASE ${database} TEMPLATE template0`);
    await client.query(`REVOKE CONNECT ON DATABASE ${database} FROM PUBLIC`);
    await pgTool("pg_restore", ["--single-transaction", "--exit-on-error"], target, { input: dump });
    await client.query(`GRANT CONNECT ON DATABASE ${database} TO ${appRole}`);
    console.log(`恢复完成，目标库 ${dbName}，已核验并恢复 ${manifest.files.length} 个原文件。`);
  } finally {
    await client.end();
  }
}

async function main() {
  const [action, directory, newUploads, ...extra] = process.argv.slice(2);
  if (action === "backup" && directory && newUploads === undefined) return backup(path.resolve(directory));
  if (action === "restore" && directory && newUploads && !extra.length) return restore(path.resolve(directory), path.resolve(newUploads));
  throw new Error("用法：npm run db:backup -- <新备份目录>，或 npm run db:restore -- <备份目录> <新上传目录>");
}

main().catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
