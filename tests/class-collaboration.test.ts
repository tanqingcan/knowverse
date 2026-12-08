import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addContribution, cardHistory, classCards, createClass, createGroup, finishGroup, joinClass, joinGroup, listGroups, publishCard, saveCard, setSharing, withdrawCard } from "@/server/classes";
import { publicPlanet } from "@/server/planets";
import { concept, makeUser, q, q1, stageOf } from "./helpers";

async function classmates() {
  const a = await makeUser("cga"), b = await makeUser("cgb");
  const topic = await concept("左外连接");
  const { classId, joinCode } = await createClass(a, "关系数据库共学");
  await joinClass(b, joinCode);
  const { groupId } = await createGroup(a, { classId, conceptId: topic, title: "连接条件互讲", capacity: 2 });
  return { a, b, topic, classId, joinCode, groupId };
}

describe("共学讨论与成果卡", () => {
  it("满组重复加入可重放，重复发言只记一次贡献和团队证据", async () => {
    const { b, topic, classId, groupId } = await classmates();
    await expect(addContribution(b, groupId, "question", "连接条件写在哪里？")).rejects.toMatchObject({ code: "forbidden" });
    await Promise.all([joinGroup(b.id, groupId), joinGroup(b.id, groupId)]);
    const stage = await stageOf(b.id, topic);
    const entry = randomUUID();
    await Promise.all([addContribution(b, groupId, "question", "连接条件写在哪里？", entry), addContribution(b, groupId, "question", "连接条件写在哪里？", entry)]);
    const [group] = await listGroups(b, classId);
    expect(group.memberCount).toBe(2);
    expect(group.contributions).toMatchObject([{ id: entry, kind: "question" }]);
    expect((await q1("SELECT count(*)::int AS n FROM learning_evidence WHERE user_id=$1 AND kind='team_work'", [b.id]))?.n).toBe(1);
    expect(await stageOf(b.id, topic)).toBe(stage);
    await expect(addContribution(b, groupId, "review", "内容已经变更", entry)).rejects.toMatchObject({ code: "entry_conflict" });
  });

  it("仅发起人能结题，重试返回同一成果，归档讨论保留且禁止新增", async () => {
    const { a, b, classId, joinCode, groupId } = await classmates();
    const observer = await makeUser("obs");
    await joinGroup(b.id, groupId);
    await addContribution(b, groupId, "review", "已核对课件中的两种写法。");
    await expect(finishGroup(b, groupId, "越过发起人结题")).rejects.toMatchObject({ code: "forbidden" });
    await expect(finishGroup(a, groupId, "  ")).rejects.toMatchObject({ code: "invalid_summary" });
    expect(await classCards(a, classId)).toEqual([]);
    const body = "保留左侧未匹配行时，右表条件应放在 ON 中。";
    const [first, retry] = await Promise.all([finishGroup(a, groupId, body), finishGroup(a, groupId, body)]);
    expect(retry.cardId).toBe(first.cardId);
    const [group] = await listGroups(b, classId);
    expect(group).toMatchObject({ status: "closed", resultCardId: first.cardId, contributions: [{ kind: "review" }] });
    expect(await classCards(b, classId)).toMatchObject([{ cardId: first.cardId, versionNo: 1, body }]);
    expect((await q1("SELECT count(*)::int AS n FROM outbox_events WHERE topic='group.closed' AND aggregate_id=$1", [groupId]))?.n).toBe(1);
    await expect(classCards(observer, classId)).rejects.toMatchObject({ code: "forbidden" });
    await joinClass(observer, joinCode);
    await expect(joinGroup(observer.id, groupId)).rejects.toMatchObject({ code: "group_closed" });
    await expect(addContribution(b, groupId, "question", "结题后的新问题")).rejects.toMatchObject({ code: "group_closed" });
  });

  it("班级只读已发布的版本，修订、并发发布和按班撤下保留个人历史", async () => {
    const { a, b, classId, topic, groupId } = await classmates();
    const { cardId } = await finishGroup(a, groupId, "讨论小结初版");
    const v1 = (await classCards(b, classId))[0].versionId;
    const v2 = await saveCard(a, { cardId: cardId!, conceptId: topic, title: "连接条件", body: "补充后的结论", draftedBy: "user", sourceMessageIds: [] });
    expect((await classCards(b, classId))[0].body).toBe("讨论小结初版");
    await expect(withdrawCard(b, v1, classId)).rejects.toMatchObject({ code: "not_found" });
    await Promise.all([publishCard(a, v1, classId), publishCard(a, v2.versionId, classId)]);
    expect(await classCards(b, classId)).toHaveLength(1);
    await publishCard(a, v2.versionId, classId);
    await withdrawCard(a, v1, classId); // A stale withdrawal cannot remove the replacement.
    expect((await classCards(b, classId))[0]).toMatchObject({ versionNo: 2, body: "补充后的结论" });
    const otherClass = await createClass(a, "另一班");
    await publishCard(a, v2.versionId, otherClass.classId);
    await withdrawCard(a, v2.versionId, classId);
    expect(await classCards(b, classId)).toEqual([]);
    expect(await classCards(a, otherClass.classId)).toHaveLength(1);
    expect(await cardHistory(a, cardId!)).toHaveLength(2);
    expect((await listGroups(b, classId))[0].resultCardId).toBe(cardId);
  });

  it("结题的最后一笔写入失败时，成果卡、公开记录和小组状态一起回滚", async () => {
    const { a, b, classId, groupId } = await classmates();
    // This temporary constraint only exists in the isolated test database. It fails the final outbox insert.
    await q("ALTER TABLE outbox_events ADD CONSTRAINT test_group_close_rollback CHECK (topic <> 'group.closed') NOT VALID");
    try {
      await expect(finishGroup(a, groupId, "核对完毕")).rejects.toMatchObject({ code: "23514" });
    } finally {
      await q("ALTER TABLE outbox_events DROP CONSTRAINT test_group_close_rollback");
    }
    expect((await listGroups(a, classId))[0]).toMatchObject({ status: "open", resultCardId: null });
    expect(await classCards(b, classId)).toEqual([]);
    expect((await q1("SELECT count(*)::int AS n FROM knowledge_cards WHERE user_id=$1", [a.id]))?.n).toBe(0);
    await finishGroup(a, groupId, "重新提交小结");
    expect((await classCards(b, classId))[0].body).toBe("重新提交小结");
  });

  it("参观读取同一共同班级内的分享开关，旧链接也只使用获准范围", async () => {
    const { a, b, classId } = await classmates();
    const outsider = await makeUser("cgout");
    const other = await createClass(a, "展示学习阶段的班级");
    await setSharing(a, other.classId, { sharePlanet: true, shareStages: true });
    await setSharing(a, classId, { sharePlanet: true, shareStages: false });
    expect((await publicPlanet(b.id, a.id, classId)).plants).toEqual([]);
    expect((await publicPlanet(b.id, a.id)).plants).toEqual([]);
    await expect(publicPlanet(outsider.id, a.id)).rejects.toMatchObject({ code: "forbidden" });
    await expect(publicPlanet(b.id, a.id, other.classId)).rejects.toMatchObject({ code: "forbidden" });
    await joinClass(b, other.joinCode);
    expect((await publicPlanet(b.id, a.id, other.classId)).plants.length).toBeGreaterThan(0);
    expect((await publicPlanet(b.id, a.id, classId)).plants).toEqual([]);
    await setSharing(a, classId, { sharePlanet: false });
    await expect(publicPlanet(b.id, a.id, classId)).rejects.toMatchObject({ code: "forbidden" });
  });
});
