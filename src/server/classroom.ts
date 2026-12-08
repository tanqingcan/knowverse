import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { q1, withTx } from "@/db";
import { createSession, getCurrentUser, hashPassword } from "./auth";
import { classroomEnabled, publicClassroomEnabled, readOnlyClassroomEnabled } from "./classroom-config";
import { AppError } from "./errors";
import { plantConcept } from "./world";

const GUEST_PREFIX = "guest-class-";
const MAX_GUESTS = 120;
const TOPICS = ["左外连接", "连接条件与过滤条件", "函数依赖"];
const SAMPLE_QUOTE = "ON 子句给出连接条件，决定元组如何配对；WHERE 子句在连接完成之后对结果元组进行筛选。";

async function classroomDestination(classId: string) {
  if (publicClassroomEnabled()) {
    const planet = await q1<{ user_id: string }>(
      `SELECT sp.user_id FROM sharing_preferences sp JOIN users u ON u.id=sp.user_id
       JOIN planets p ON p.user_id=u.id
       WHERE sp.class_id=$1 AND sp.share_planet AND u.is_demo AND u.handle='xingye'`, [classId],
    );
    if (planet) return `/visit?user=${planet.user_id}&class=${classId}`;
  }
  return `/space?p=galaxy&class=${classId}`;
}

export async function enterClassroom(code: string) {
  if (!classroomEnabled()) throw new AppError("classroom_closed", "课堂体验暂未开放", 404);
  const digest = (value: string) => createHash("sha256").update(value).digest();
  if (!publicClassroomEnabled() && !timingSafeEqual(digest(code), digest(process.env.CLASSROOM_ACCESS_CODE!))) {
    throw new AppError("classroom_invite", "邀请链接无效，请重新扫描课堂二维码", 403);
  }
  const current = await getCurrentUser();
  if (readOnlyClassroomEnabled()) {
    const visitor = await q1<{ id: string }>("SELECT id FROM users WHERE handle='demo' AND is_demo AND onboarded_at IS NOT NULL");
    if (!visitor) throw new AppError("classroom_missing", "演示星球尚未准备好", 503);
    if (current?.id !== visitor.id) await createSession(visitor.id);
    return { href: "/space" };
  }
  if (current) {
    const enrolled = await q1<{ id: string }>(
      `SELECT c.id FROM classes c JOIN class_members m ON m.class_id=c.id
       JOIN users owner ON owner.id=c.owner_user_id AND owner.handle='ahe' AND owner.is_demo
       WHERE c.join_code='KV2026' AND m.user_id=$1`, [current.id],
    );
    return { href: enrolled ? await classroomDestination(enrolled.id) : current.onboardedAt ? "/space" : "/welcome" };
  }

  const suffix = randomBytes(8).toString("hex");
  const passwordHash = hashPassword(randomBytes(32).toString("base64url"));
  const displayName = `旅人 ${suffix.slice(0, 4).toUpperCase()}`;
  const entry = await withTx(async db => {
    const classroom = await q1<{ id: string }>(
      `SELECT c.id FROM classes c JOIN users owner ON owner.id=c.owner_user_id AND owner.handle='ahe' AND owner.is_demo
       WHERE c.join_code='KV2026' FOR UPDATE OF c`, [], db,
    );
    const topics = (await db.query<{ id: string; name: string; subject: string }>(
      `SELECT k.id, k.name, k.subject_id AS subject FROM concepts k JOIN subjects s ON s.id=k.subject_id
       WHERE s.code='dbms' AND k.owner_user_id IS NULL AND k.archived_at IS NULL AND k.name=ANY($1::text[])
       ORDER BY array_position($1::text[], k.name)`, [TOPICS],
    )).rows;
    if (!classroom || topics.length !== TOPICS.length) {
      throw new AppError("classroom_missing", "演示班或课堂题库尚未准备好", 503);
    }
    const guests = await q1<{ count: number }>(
      `SELECT count(*)::int AS count FROM class_members m JOIN users u ON u.id=m.user_id
       WHERE m.class_id=$1 AND u.is_demo AND starts_with(u.handle, $2)`, [classroom.id, GUEST_PREFIX], db,
    );
    if (guests!.count >= MAX_GUESTS) throw new AppError("classroom_full", "课堂体验名额已满", 429);

    const { id } = (await db.query<{ id: string }>(
      `INSERT INTO users (handle, display_name, password_hash, is_demo, onboarded_at)
       VALUES ($1,$2,$3,true,now()) RETURNING id`, [GUEST_PREFIX + suffix, displayName, passwordHash],
    )).rows[0];
    await db.query("SELECT set_config('app.user_id', $1, true)", [id]);
    await db.query("INSERT INTO class_members (class_id,user_id) VALUES ($1,$2)", [classroom.id, id]);
    await db.query("INSERT INTO sharing_preferences (class_id,user_id) VALUES ($1,$2)", [classroom.id, id]);
    const planet = (await db.query<{ id: string }>(
      "INSERT INTO planets (user_id,name) VALUES ($1,$2) RETURNING id", [id, displayName + "的星球"],
    )).rows[0];
    const [natal, ...otherTopics] = topics;
    const { plantId } = await plantConcept(db, id, natal.id, { species: "iris", color: "mist", nickname: "潮汐" }, "seed");
    for (const topic of otherTopics) await plantConcept(db, id, topic.id, undefined, "seed");
    await db.query("UPDATE planets SET natal_plant_id=$2 WHERE id=$1", [planet.id, plantId]);

    // 预置一条可继续追问的会话，出处限定到演示班的公共讲义及真实原文片段。
    const source = await q1<{ id: string }>(
      `SELECT ch.id FROM material_chunks ch JOIN material_versions v ON v.id=ch.version_id
       JOIN materials m ON m.id=v.material_id
       WHERE m.owner_user_id IS NULL AND m.subject_id=$1 AND m.archived_at IS NULL
         AND m.title='第3章 SQL 连接查询（讲义）' AND v.status='ready' AND strpos(ch.content,$2)>0
       ORDER BY v.version_no DESC, ch.ord LIMIT 1`, [natal.subject, SAMPLE_QUOTE], db,
    );
    const conv = (await db.query<{ id: string }>(
      `INSERT INTO conversations (user_id,title,subject_id,focus_concept_id,origin)
       VALUES ($1,'LEFT JOIN 里 ON 和 WHERE 的区别',$2,$3,'seed') RETURNING id`, [id, natal.subject, natal.id],
    )).rows[0];
    const question = (await db.query<{ id: string }>(
      `INSERT INTO messages (conversation_id,user_id,seq,role,content,completed_at)
       VALUES ($1,$2,1,'user','LEFT JOIN 的右表条件写在 ON 或 WHERE 里，有什么区别？',now()) RETURNING id`, [conv.id, id],
    )).rows[0];
    const answer = (await db.query<{ id: string }>(
      `INSERT INTO messages (conversation_id,user_id,seq,role,content,completed_at,mode,basis,reply_to_id)
       VALUES ($1,$2,2,'assistant',$3,now(),'demo',$4,$5) RETURNING id`,
      [conv.id, id, "把右表条件放在 `ON` 中，没匹配到的左表行仍然在结果中。放进 `WHERE` 后，右表列为 NULL 的行可能被过滤掉。" +
        (source ? " [资料1]" : ""), source ? "materials" : "general", question.id],
    )).rows[0];
    if (source) await db.query(
      `INSERT INTO message_citations (message_id,chunk_id,ref_label,quote,ord) VALUES ($1,$2,'资料1',$3,1)`,
      [answer.id, source.id, SAMPLE_QUOTE],
    );
    await db.query(
      `INSERT INTO message_concepts (message_id,concept_id,source,status,decided_at)
       VALUES ($1,$2,'context','confirmed',now())`, [question.id, natal.id],
    );
    await db.query("UPDATE users SET last_plant_id=$2,last_conversation_id=$3 WHERE id=$1", [id, plantId, conv.id]);
    return { id, classId: classroom.id };
  });
  await createSession(entry.id);
  return { href: await classroomDestination(entry.classId) };
}
