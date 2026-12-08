/**
 * 只读参观按双方所在班级的分享设置取数。旧链接会选择一个已授权的共同班级。
 *  - share_planet → 星球名、本命花外观、花圃结构
 *  - share_stages → 植物列表（含成长阶段，不含对话/练习/证据等私有内容）
 * 复用 sharing_preferences 的分享开关（与 classes.ts 的 galaxy() 同一套权限语义），
 * 未公开任何内容时返回 403。
 */
import { q, q1 } from "@/db";
import type { LayoutItem } from "@/lib/layout-api";
import { forbidden, notFound } from "./errors";

export type PublicPlanet = {
  userId: string;
  displayName: string;
  planetName: string | null;
  natalPlant: {
    id: string;
    conceptName: string | null;
    species: string;
    color: string;
    nickname: string | null;
  } | null;
  gardens: { id: string; name: string; subjectId: string; subjectName: string; sortOrder: number }[];
  plants: {
    id: string;
    gardenId: string;
    conceptId: string;
    conceptName: string;
    species: string;
    color: string;
    nickname: string | null;
    stage: string;
    isNatal: boolean;
  }[];
  /** 参观只读：对方「已发布」的创造模式布局（未发布则为空数组） */
  decor: LayoutItem[];
};

export async function publicPlanet(viewerId: string, targetUserId: string, classId: string | null = null): Promise<PublicPlanet> {
  const shared = await q1<{ stages: boolean }>(
    `SELECT sp.share_stages AS stages
     FROM sharing_preferences sp JOIN class_members viewer ON viewer.class_id=sp.class_id AND viewer.user_id=$2
     WHERE sp.user_id=$1 AND sp.share_planet AND ($3::uuid IS NULL OR sp.class_id=$3)
     ORDER BY sp.share_stages DESC, sp.class_id LIMIT 1`, [targetUserId, viewerId, classId]);
  if (!shared) throw forbidden();
  const target = await q1<{
    id: string;
    displayName: string;
    planetId: string | null;
    planetName: string | null;
    natalPlantId: string | null;
    natalSpecies: string | null;
    natalColor: string | null;
    natalNickname: string | null;
    natalConceptName: string | null;
  }>(
    `SELECT u.id, u.display_name AS "displayName", pl.id AS "planetId", pl.name AS "planetName",
            pl.natal_plant_id AS "natalPlantId", np.species AS "natalSpecies", np.color AS "natalColor",
            np.nickname AS "natalNickname", k.name AS "natalConceptName"
     FROM users u
     LEFT JOIN planets pl ON pl.user_id = u.id
     LEFT JOIN plants np ON np.id = pl.natal_plant_id
     LEFT JOIN concepts k ON k.id = np.concept_id
     WHERE u.id = $1`,
    [targetUserId],
  );
  if (!target) throw notFound("用户");

  const natalPlant = target.natalPlantId && target.natalSpecies && target.natalColor
    ? {
        id: target.natalPlantId,
        conceptName: target.natalConceptName,
        species: target.natalSpecies,
        color: target.natalColor,
        nickname: target.natalNickname,
      }
    : null;

  let gardens: PublicPlanet["gardens"] = [];
  if (target.planetId) {
    gardens = await q(
      `SELECT g.id, g.name, g.subject_id AS "subjectId", s.name AS "subjectName", g.sort_order AS "sortOrder"
       FROM gardens g JOIN subjects s ON s.id = g.subject_id
       WHERE g.planet_id = $1 AND g.archived_at IS NULL ORDER BY g.sort_order, g.created_at`,
      [target.planetId],
    );
  }

  let plants: PublicPlanet["plants"] = [];
  if (shared.stages && target.planetId) {
    plants = await q(
      `SELECT p.id, p.garden_id AS "gardenId", p.concept_id AS "conceptId", k.name AS "conceptName",
              p.species, p.color, p.nickname, coalesce(ls.stage, 'seed') AS stage,
              p.id = $2 AS "isNatal"
       FROM plants p JOIN gardens g ON g.id = p.garden_id JOIN concepts k ON k.id = p.concept_id
       LEFT JOIN learning_states ls ON ls.user_id = $3 AND ls.concept_id = p.concept_id
       WHERE g.planet_id = $1 AND p.archived_at IS NULL ORDER BY p.created_at`,
      [target.planetId, target.natalPlantId, targetUserId],
    );
  }

  // 创造模式布局：只有对方明确「发布」过，才向参观者展示（只读）
  let decor: PublicPlanet["decor"] = [];
  if (target.planetId) {
    const layout = await q1<{ id: string; status: string; published: LayoutItem[] | { items: LayoutItem[] } | null }>(
      `SELECT id, status, published_items AS published FROM planet_layouts WHERE planet_id = $1`, [target.planetId]);
    if (layout?.published) {
      decor = Array.isArray(layout.published) ? layout.published : layout.published.items;
    } else if (layout?.status === "published") {
      decor = await q<PublicPlanet["decor"][number]>(
        `SELECT instance_id AS "instanceId", kind, x, z, rot, scale, width, length, color, stage, parts
         FROM planet_layout_items WHERE layout_id = $1 ORDER BY sort_order`, [layout.id]);
    }
  }

  return {
    userId: target.id,
    displayName: target.displayName,
    planetName: target.planetName,
    natalPlant,
    gardens,
    plants,
    decor,
  };
}
