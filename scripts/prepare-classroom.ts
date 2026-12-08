/** Fill missing demo planet layouts without touching user accounts or existing designs. */
import "./env";
import { DEFAULT_HOME_LAYOUT } from "@/lib/home/home-layout";
import { pool, q, runAsUser } from "@/db";
import { publishLayout, saveDraft, type LayoutItemInput } from "@/server/layouts";

const override: Record<"xingye" | "ahe", Record<string, Partial<LayoutItemInput>>> = {
  xingye: { cottage: { rot: -13 }, greenhouse: { x: -1.21, z: -0.81 }, pond: { x: 0.75, z: 2.02 } },
  ahe: { cottage: { x: 1.24, z: -1.03, rot: -47 }, greenhouse: { x: -0.86, z: -1.27 }, pond: { x: -0.82, z: 2.0 } },
};
const accents: Record<"xingye" | "ahe", LayoutItemInput[]> = {
  xingye: [
    { kind: "tree", x: 1.62, z: -0.88, scale: 0.95, color: "#DEA5B8" },
    { kind: "bush", x: -1.33, z: 0.45, scale: 0.75, color: "#97B78A" },
    { kind: "rose", x: -1.08, z: 0.64, scale: 1.2, stage: "bloom" },
    { kind: "rose", x: -0.97, z: 0.85, scale: 0.9, stage: "bloom" },
  ],
  ahe: [
    { kind: "tree", x: -1.73, z: -1.14, scale: 1.06, color: "#93BEA5" },
    { kind: "tree", x: 1.83, z: -0.48, scale: 0.83, color: "#D4B776" },
    { kind: "pot", x: 1.17, z: -0.31, scale: 0.82, color: "#E2AA80" },
    { kind: "lotus", x: -0.76, z: 1.94, scale: 1.04, stage: "bloom" },
  ],
};

async function main() {
  const accounts = await q<{ id: string; handle: "xingye" | "ahe"; existing: boolean }>(
    `SELECT u.id, u.handle, pl.id IS NOT NULL AS existing
     FROM users u JOIN planets p ON p.user_id=u.id LEFT JOIN planet_layouts pl ON pl.planet_id=p.id
     WHERE u.is_demo AND u.handle IN ('xingye','ahe') ORDER BY u.handle`,
  );
  if (accounts.length !== 2) throw new Error("请先在隔离的演示库初始化课堂演示账号");
  for (const account of accounts) {
    if (account.existing) {
      console.log(`${account.handle} 已有布局，保留其当前记录`);
      continue;
    }
    const items = DEFAULT_HOME_LAYOUT.map(item => ({
      ...item,
      instanceId: item.id,
      scale: item.kind === "grassGroup" || item.kind === "wildflowerGroup" ? 0.5 : item.scale,
      ...override[account.handle][item.kind],
    }));
    await runAsUser(account.id, async () => {
      const draft = await saveDraft(account, 0, [...items, ...accents[account.handle]]);
      await publishLayout(account, draft.revision);
    });
    console.log(`${account.handle} 已发布 ${items.length + accents[account.handle].length} 项布局`);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => pool.end());
