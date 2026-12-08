import "./env";
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { Client } from "pg";
import { q } from "@/db";

/**
 * 安全自查（防御方视角）
 *
 * 检查项：
 *   1. 实际用应用角色连接，检查角色权限和关键表上的 RLS
 *   2. 行级安全：带 user_id 的表都启用策略（或已登记例外）
 *   3. 沙箱隔离：只读角色无法连接业务库
 *   4. 口令存储：全部是 scrypt 哈希，没有明文
 *   5. 仓库卫生：.env 未被跟踪
 *   6. SQL 拼接：列出所有在 SQL 模板里做插值的代码位置，供人工确认
 *
 * 用法：npm run security:audit（有失败项时退出码非 0）
 */

type Check = { id: string; title: string; ok: boolean; detail: string };
const results: Check[] = [];

const RLS_ALLOWLIST = [
  "auth_sessions", "planets", "learning_states", "class_members", "sharing_preferences",
  "learning_intents", "study_group_members", "contributions", "knowledge_cards",
];

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

async function main() {
  const bizDb = decodeURIComponent(new URL(process.env.DATABASE_URL!).pathname.slice(1));
  // 1) 非超级用户表所有者也可能绕过 RLS，直接以应用身份核对。
  const appUrl = process.env.APP_DATABASE_URL;
  let appOk = false;
  let appDetail = "缺少 APP_DATABASE_URL";
  if (appUrl) {
    const app = new Client({ connectionString: appUrl });
    try {
      await app.connect();
      const { rows: [actual] } = await app.query<{ database: string; limited: boolean; ddl: boolean; rls: boolean }>(`
        SELECT current_database() AS database, NOT (rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole) AS limited,
          has_schema_privilege('public', 'CREATE') AS ddl,
          row_security_active('public.messages')
            AND row_security_active('public.memories')
            AND row_security_active('public.material_chunks') AS rls
        FROM pg_roles WHERE rolname = current_user`);
      appOk = actual.database === bizDb && actual.limited && !actual.ddl && actual.rls;
      appDetail = `连接业务库=${actual.database === bizDb}，受限角色=${actual.limited}，可创建表=${actual.ddl}，关键表 RLS 生效=${actual.rls}`;
    } catch (e: any) {
      appDetail = `应用连接检查失败（${e.code ?? "无错误码"}）`;
    } finally {
      await app.end().catch(() => {});
    }
  }
  results.push({
    id: "S1", title: "运行时身份受限，关键表的行级安全生效",
    ok: appOk, detail: appDetail,
  });

  // 2) RLS 覆盖
  const missing = await q<{ relname: string }>(`
    SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN information_schema.columns col ON col.table_schema = 'public' AND col.table_name = c.relname AND col.column_name = 'user_id'
    WHERE n.nspname = 'public' AND c.relkind IN ('r','p') AND NOT c.relrowsecurity
      AND NOT (c.relname = ANY($1::text[]))`, [RLS_ALLOWLIST]);
  results.push({
    id: "S2", title: "带 user_id 的表都启用行级安全（或已登记例外）",
    ok: missing.length === 0,
    detail: missing.length ? missing.map((m) => m.relname).join(", ") : "全部覆盖",
  });

  // 3) 先验证沙箱凭据能建立只读连接，再确认业务库在连接阶段拒绝它。
  const sandboxUrl = process.env.SANDBOX_DATABASE_URL;
  let sandboxBlocked = false;
  let sandboxDetail = "未配置 SANDBOX_DATABASE_URL，跳过";
  if (sandboxUrl) {
    const sandbox = new Client({ connectionString: sandboxUrl });
    try {
      await sandbox.connect();
      const { rows: [readOnly] } = await sandbox.query("SHOW transaction_read_only");
      if (readOnly.transaction_read_only !== "on") throw new Error("沙箱连接的事务默认可写");
      const business = new URL(process.env.DATABASE_URL!);
      const user = new URL(sandboxUrl);
      business.username = user.username;
      business.password = user.password;
      business.searchParams.delete("user");
      business.searchParams.delete("password");
      const check = new Client({ connectionString: business.href });
      try {
        await check.connect();
        sandboxDetail = `沙箱角色可以连接业务库 ${bizDb}`;
      } catch (e: any) {
        sandboxBlocked = e.code === "42501";
        sandboxDetail = sandboxBlocked ? "业务库拒绝连接（42501）" : `连接失败原因未经证实（${e.code ?? "无错误码"}）`;
      } finally {
        await check.end().catch(() => {});
      }
    } catch (e: any) {
      sandboxDetail = `未能验证有效的只读沙箱连接：${e.code ?? e.message}`;
    } finally {
      await sandbox.end().catch(() => {});
    }
  }
  results.push({ id: "S3", title: "SQL 练习沙箱无法访问业务库", ok: sandboxBlocked, detail: sandboxDetail });

  // 4) 口令存储
  const badPw = await q<{ n: number }>(
    `SELECT count(*)::int AS n FROM users WHERE password_hash NOT LIKE 'scrypt$%'`);
  results.push({ id: "S4", title: "口令只存 scrypt 哈希", ok: badPw[0].n === 0, detail: `不合规 ${badPw[0].n} 行` });

  // 5) .env 未被 git 跟踪
  let tracked = "";
  try { tracked = execSync("git ls-files .env", { encoding: "utf8" }).trim(); } catch { /* 非 git 仓库 */ }
  results.push({ id: "S5", title: ".env 未进入版本库", ok: tracked === "", detail: tracked ? "仍被跟踪" : "未跟踪" });

  // 6) SQL 模板插值的位置（人工确认清单）
  const sites: string[] = [];
  for (const f of walk(path.resolve(process.cwd(), "src"))) {
    const lines = fs.readFileSync(f, "utf8").split(/\r?\n/);
    lines.forEach((line, i) => {
      if (/(?:\bq1?|\.query)\(\s*`/.test(line) ) {
        // 找到模板字符串内的插值（可能跨行，做简单的前后 30 行窗口扫描）
        const window = lines.slice(i, i + 30).join("\n");
        const end = window.indexOf("`");
        const tpl = window.slice(0, window.indexOf("`", end + 1));
        if (tpl.includes("${")) sites.push(`${path.relative(process.cwd(), f)}:${i + 1}`);
      }
    });
  }
  results.push({
    id: "S6", title: "SQL 模板插值需人工确认（参数化或已转义）",
    ok: true,
    detail: sites.length
      ? `${sites.length} 处：` + [...new Set(sites)].map((s) => {
          if (s.includes("sandbox.ts")) return `${s}（SQL 练习沙箱：按设计执行用户 SELECT，只读事务 + 2s 超时 + 独立库）`;
          if (s.includes("materials.ts")) return `${s}（常量片段 VISIBLE，内含 $1 占位符，值仍参数化）`;
          return `${s}（需人工确认）`;
        }).join("；")
      : "无",
  });

  for (const c of results) {
    console.log(`${c.ok ? "✓" : "✗"} ${c.id}  ${c.title}${c.id === "S6" ? "" : c.ok ? "" : `  ← ${c.detail}`}`);
    if (c.id === "S6" || !c.ok) console.log(`      ${c.detail}`);
  }
  const failed = results.filter((c) => !c.ok);
  console.log(`\n${results.length} 项安全检查：${failed.length} 项失败`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
