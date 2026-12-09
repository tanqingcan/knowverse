# 数据库设计说明：概念模型、关系模式与规范化

> 本文档为**草稿，待团队审阅**。数字（表数、约束数）由当前 migration 在 PostgreSQL 16 上实际统计得出。

## 1. 设计目标与原则

1. **关系数据库是业务权威来源**：消息、证据、状态、引用全部持久化在 PostgreSQL；浏览器只保存“记住的面板”等便利信息。
2. **一个事实只存一处**；必须冗余时（汇总状态、消息上的 `user_id`）写清楚维护方式，并让数据库约束兜底。
3. **多对多一律使用关联表**；不在字段中用逗号拼接 ID；核心业务关系不放进 JSON。
4. **jsonb 只用于不参与关系查询的内容**：判题规格 `task_versions.answer_spec`、评价维度明细 `evaluations.rubric`、模型调用轨迹 `model_calls.tool_trace`、outbox 载荷 `outbox_events.payload`。
5. **可追溯**：资料、题目、学习卡都有版本；证据修正不删除，只写撤销原因；状态变化写入成长事件。
6. **权限进入 SQL**：所有读取都带 `user_id = $1`（或“公共资料 / 本人资料”条件），不依赖前端过滤。

迁移 0032 后共有 57 张逻辑表（排除分区子表与视图）。键目录见 [候选键清单](schema/candidate-keys.md)，新增的片段知识点与持久向量见 [教材检索设计](retrieval.md)。其余早期设计说明需结合后续迁移阅读，范式结论以已确认的业务依赖为准。

迁移 0033 在共学小组增加可空外键 `study_groups.result_card_id`，指向 `knowledge_cards.id`。带成果卡的小组必须处于 `closed` 状态，非空卡编号的部分唯一索引保证同一张卡至多作为一个小组的成果。版本发布仍由 `card_publications` 记录。发起人结题时锁定小组行，创建初版、发布给本班、保存成果引用和关闭小组在同一事务提交。[班级共学接口](api/galaxy.md#班级共学与成果卡)

## 2. 概念模型（E-R）

迁移 0032 的系统目录生成了 57 个逻辑表、109 条外键的全库逻辑 ER 图及八个业务域的字段级分图。Chen 概念图用于解释业务实体与联系。[关系建模图册](er/advanced/README.md)

教材风格（Chen 表示法）E-R 图位于 `docs/er/`：

| 文件 | 内容 |
|---|---|
| `er-overview.svg/png` | 总览：17 个强实体、2 个弱实体（双线矩形）、30 个联系（菱形）及基数；粗线表示全部参与 |
| `er-1-world` | 用户、星球、花圃、植物、学科、知识点、别名（弱实体）、学习目标 |
| `er-2-dialogue` | 会话、消息、模型调用、资料、资料版本（弱）、资料片段（弱），以及“标注”“引用”两个带属性的多对多联系 |
| `er-3-growth` | 题目、题目版本（弱）、提示（弱）、作答、评价、学习证据、笔记、成长事件，以及带属性的“当前状态”联系 |
| `er-4-class` | 班级、学习意愿、共学小组、贡献（三元联系）、学习卡与卡片版本（弱） |

图由 `docs/er/gen_er.py`（Graphviz）生成，可编辑后重新运行。

### 2.1 关键的实体边界判断

| 问题 | 结论与理由 |
|---|---|
| 知识点与植物是不是同一实体？ | **不是**。知识点是学科中的概念（可多人共享课程目录）；植物是“某个用户的花圃里对这个知识点的外观实例”（花种、花色、位置）。更换外观只改 `plants`，学习记录挂在（用户, 知识点）上，因此不受影响。 |
| 学习状态挂在植物上还是（用户, 知识点）上？ | 挂在 **（用户, 知识点）**：同一知识点即使植物被删除或重种，证据与状态也不丢失；`learning_states` 是“用户—知识点”联系的属性。 |
| 会话消息与练习作答是否合并？ | **分开**。消息是对话文本；作答有题目版本、模式、幂等键、提示使用和评价，生命周期不同。 |
| 资料、版本、片段的关系 | 版本是资料的弱实体（版本号只在资料内唯一）；片段是版本的弱实体（序号只在版本内唯一）。引用绑定到片段，从而绑定到**不可变的版本**。 |
| 题目与题目版本 | 作答引用题目版本；题目修改产生新版本，旧作答的判题依据不变。“题族”`family_key` 把原题与变式联系起来。 |
| 状态历史与成长事件是否拆成两张表？ | **合并为 `growth_events`**（`event_type` 区分 planted / evidence_added / stage_changed / evidence_revoked / appearance_changed / natal_chosen）。二者都是“按时间追加、按用户与知识点回看”的事件流，时间轴与回放只需读一张表；拆表只会增加 UNION。 |
| AI 提出的新概念放哪里？ | `concept_suggestions`。AI 只能提议，用户接受后才在 `concepts` 中建立个人知识点；不会自动合并或新建。 |

## 3. 关系模式

关系模式图：`docs/schema/schema-core.svg`（P0/P1 核心 32 张表）与 `docs/schema/schema-enhanced.svg`（增强 12 张表），由 `docs/schema/gen_schema.py` 从数据库目录自动生成，与实际 migration 一致。

以下按模块列出（下划线为主码，`→` 为外码）：

**身份与世界**
- users(<u>id</u>, handle UNIQUE, display_name, password_hash, is_demo, timezone, reduced_motion, render_mode, onboarded_at, last_conversation_id → conversations, last_plant_id → plants, created_at)
- auth_sessions(<u>id</u>, user_id → users, token_hash UNIQUE, created_at, expires_at, revoked_at)
- planets(<u>id</u>, user_id → users UNIQUE, name, sky_theme, natal_plant_id → plants DEFERRABLE, created_at)
- subjects(<u>id</u>, owner_user_id → users NULL=公共, code, name, description)；公共 code 唯一、个人 (owner, code) 唯一（部分唯一索引）
- concepts(<u>id</u>, subject_id → subjects, owner_user_id → users, name, name_norm, summary, archived_at)；(subject, name_norm) 在公共/个人范围内唯一
- concept_aliases(<u>id</u>, concept_id → concepts, alias, alias_norm)；UNIQUE(concept_id, alias_norm)
- concept_prerequisites(<u>concept_id → concepts, prereq_concept_id → concepts</u>)；CHECK 不自指 + 触发器防环
- gardens(<u>id</u>, planet_id → planets, subject_id → subjects, name, sort_order)；UNIQUE(planet_id, subject_id)
- plants(<u>id</u>, garden_id → gardens, concept_id → concepts, species, color, nickname, lon, lat)；UNIQUE(garden_id, concept_id)
- learning_goals(<u>id</u>, user_id → users, subject_id → subjects, title, status)
- goal_concepts(<u>goal_id → learning_goals, concept_id → concepts</u>, route_order)

**对话与历史**
- conversations(<u>id</u>, user_id → users, title, subject_id, goal_id, focus_concept_id, origin, created_at, updated_at, archived_at)；UNIQUE(id, user_id) 供复合外键引用
- messages(<u>id</u>, (conversation_id, user_id) → conversations(id, user_id), seq, role, content, status, mode, reply_to_id → messages, model_call_id → model_calls, basis, error_message, created_at, completed_at)；UNIQUE(conversation_id, seq)
- model_calls(<u>id</u>, user_id → users, purpose, mode, provider, model, status, started_at, finished_at, latency_ms, prompt_tokens, completion_tokens, error_code, error_message, tool_trace jsonb)
- message_concepts(<u>message_id → messages, concept_id → concepts</u>, source, status, confidence, decided_at)
- concept_suggestions(<u>id</u>, user_id, message_id → messages, subject_id, raw_name, name_norm, status, accepted_concept_id → concepts)；UNIQUE(message_id, name_norm)
- message_citations(<u>id</u>, message_id → messages, chunk_id → material_chunks, ref_label, quote, ord)；UNIQUE(message_id, chunk_id)

**资料**
- materials(<u>id</u>, owner_user_id → users NULL=课程公共, subject_id, title, course, kind, archived_at)
- material_versions(<u>id</u>, material_id → materials, version_no, file_name, file_type, mime_type, byte_size, sha256, storage_path, status, status_detail, page_count, uploaded_by_user_id, uploaded_at, processed_at)；UNIQUE(material_id, version_no)
- material_chunks(<u>id</u>, version_id → material_versions, ord, page_no, paragraph_no, heading, content)；UNIQUE(version_id, ord)
- material_concepts(<u>version_id → material_versions, concept_id → concepts</u>, status, hit_count)

**练习、证据与成长**
- tasks(<u>id</u>, subject_id, owner_user_id, kind, title, family_key)；task_concepts(<u>task_id, concept_id</u>)
- task_versions(<u>id</u>, task_id → tasks, version_no, prompt, is_variant, difficulty, answer_spec jsonb, dataset_key, source, source_chunk_id, model_call_id)；UNIQUE(task_id, version_no)
- task_hints(<u>id</u>, task_version_id → task_versions, ord, content)；UNIQUE(task_version_id, ord)
- attempts(<u>id</u>, user_id → users, task_version_id → task_versions, mode, conversation_id, answer, status, submit_key, started_at, submitted_at)；UNIQUE(user_id, submit_key)
- hint_events(<u>id</u>, attempt_id → attempts, hint_id → task_hints, shown_at)；UNIQUE(attempt_id, hint_id)
- evaluations(<u>id</u>, attempt_id → attempts UNIQUE, evaluator, verdict, score, feedback, rubric jsonb, uncertainty, model_call_id)
- notes(<u>id</u>, user_id, concept_id, source_message_id → messages, title, content)
- learning_evidence(<u>id</u>, user_id, concept_id, kind, attempt_id, message_id, note_id, material_version_id, used_hints, ai_assisted, detail, origin, created_at, revoked_at, revoke_reason)；UNIQUE(attempt_id, concept_id, kind) WHERE attempt_id IS NOT NULL；CHECK 撤销时间与原因同时存在
- learning_states(<u>user_id → users, concept_id → concepts</u>, stage, stage_reason, last_evidence_at, review_due_at, updated_at, version)
- growth_events(<u>id</u>, user_id, concept_id, event_type, from_stage, to_stage, evidence_id → learning_evidence, reason, origin, created_at)

**增强**：classes、class_members(<u>class_id, user_id</u>)、sharing_preferences(<u>class_id, user_id</u> → class_members)、learning_intents((class_id, user_id) → class_members)、study_groups、study_group_members(<u>group_id, user_id</u>)、contributions((group_id, user_id) → study_group_members)、knowledge_cards、card_versions(UNIQUE(card_id, version_no))、card_sources(<u>card_version_id, message_id</u>)、card_publications(<u>card_version_id, class_id</u>)、outbox_events(<u>id</u> identity)。

> 复合外键的作用：`contributions` 只能由小组成员写入；`learning_intents`、`sharing_preferences` 只能属于班级成员。这些“成员资格”约束由数据库保证，而不是只靠应用代码。

## 4. 规范化分析

以下展示核心模式和局部业务依赖。记号 K 为候选键，F 为函数依赖集。全库分析范围见 [函数依赖复核](schema/normalization-analysis.md)。

### 4.1 选课式反例：为什么 `plants` 与 `concepts`、`learning_states` 分开

若把它们合成一张“植物”宽表：

P(user_id, concept_id, concept_name, subject_id, species, color, lon, lat, stage, stage_reason)

F = { concept_id → concept_name, subject_id；(user_id, concept_id) → species, color, lon, lat, stage, stage_reason }

候选键 K = (user_id, concept_id)。`concept_name`、`subject_id` 只依赖 K 的一部分 `concept_id`，是**部分依赖**，P 只满足 1NF。后果：
- 更新异常：知识点改名要改所有用户的所有行；
- 插入异常：课程目录里的新知识点在没有人种下之前无法存在；
- 删除异常：最后一个用户删除植物，知识点信息随之消失。

分解为：
- concepts(concept_id, name, subject_id)　F₁ = { concept_id → name, subject_id }，K = concept_id，BCNF；
- plants(plant_id, garden_id, concept_id, species, color, lon, lat)，K = plant_id 与 (garden_id, concept_id)，分别可定位一株植物；
- learning_states(user_id, concept_id, stage, …)，K = (user_id, concept_id)，每人每知识点保存一份当前状态。

**无损连接**：在简化关系 P(user_id, concept_id, concept_name, stage) 中，知识点投影与状态投影的交集是 concept_id，它决定知识点投影所有属性。该二元分解无损，并保留 concept_id → concept_name 和 (user_id, concept_id) → stage。

### 4.2 `messages` 的受控冗余与部分依赖

messages(id, conversation_id, user_id, seq, role, content, …)

候选键有 id 和 (conversation_id, seq)。同一会话只有一个所属用户，因此 conversation_id → user_id，非主属性 user_id 对复合候选键存在**部分依赖**。这张关系未达到 2NF。

保留它的原因：历史检索的每个子查询都需要“本人”条件，`messages_user_created_idx (user_id, created_at)` 与三路关键词候选都直接以 `user_id = $1` 过滤；若不冗余，每次都要与 conversations 连接后才能过滤权限。

一致性维护：**复合外键** `(conversation_id, user_id) REFERENCES conversations(id, user_id)`。数据库保证 messages.user_id 永远等于所属会话的 user_id，冗余不会产生不一致（更新异常被约束消除）。这是“规范化程度 vs 应用开发便利”的一个明确权衡。

### 4.3 资料版本、片段与引用

- material_versions(id, material_id, version_no, file_name, sha256, status, …)：K = id，也可 (material_id, version_no)。F = { id → 其余；(material_id, version_no) → 其余 }，所有决定因素都是候选键，BCNF。
- material_chunks(id, version_id, ord, page_no, paragraph_no, content)：K = id 与 (version_id, ord)，BCNF。
- message_citations(id, message_id, chunk_id, ref_label, quote, ord)：K = id 与 (message_id, chunk_id)。

一个容易出错的设计是在 message_citations 中再存 `material_id`、`version_no`、`page_no`：它们都由 chunk_id 决定（chunk_id → version_id → material_id），是传递依赖，并且会在资料更新时产生“引用显示的页码与实际片段不符”的更新异常。本设计只存 chunk_id；由于片段属于**不可变的版本**（新内容只能产生新版本），引用永远指向当时依据的那段文字。`quote` 是引用时的摘录快照，用于展示与审计，不参与任何依赖推导（可视为“事件发生时的值”，而不是可更新的事实）。

### 4.4 `learning_states` 汇总与 `learning_evidence`

learning_states(user_id, concept_id, stage, stage_reason, last_evidence_at, review_due_at, version)

stage 实际上是“该用户该知识点所有有效证据的函数”：stage = f({ kind | evidence(user, concept), revoked_at IS NULL })。从信息角度它是**可推导的冗余**。

保留原因：星球首页需要一次性取出全部植物的阶段，若每次都聚合证据，查询要对每株植物做分组与规则计算；汇总表让首页读取变为一次主键连接。

一致性维护：
1. 只有 `src/server/growth.ts` 的 `addEvidence / revokeEvidence` 能改变状态，并且总在同一事务中：写证据 → `SELECT … FOR UPDATE` 锁定状态行 → 按全部有效证据**重新计算**（不是增量 +1）→ 写状态 → 写 growth_events → 写 outbox；
2. 重新计算而不是增量更新，因此即使历史中有撤销，结果也与证据一致；
3. 可以随时从证据重建汇总（测试“撤销证据后重新计算”覆盖了这一点）。

growth_events 的设计：它记录的是**发生过的事件**（含当时的 from/to 阶段与原因），属于追加型日志，不会被更新，因此不存在更新异常；它不替代证据，只用于时间轴与回放。

### 4.5 `goal_concepts`、`message_concepts`、`task_concepts`

三者都是纯关联表，K 为两个外码组合；非主属性（route_order、source、status、confidence）完全依赖整个键，BCNF。用关联表而不是数组/逗号字段，使“按知识点检索历史”可以直接走 `message_concepts_concept_idx (concept_id, status)`。

## 5. 约束、索引与查询的对应

| 真实查询条件 | 索引 / 约束 |
|---|---|
| 历史：本人 + 时间 | `messages_user_created_idx (user_id, created_at)` |
| 历史：关键词（问题/回答/标题） | `messages_content_trgm_idx`、`conversations_title_trgm_idx`（GIN gin_trgm_ops） |
| 历史：知识点 | `message_concepts_pk (message_id, concept_id)`、`message_concepts_concept_idx (concept_id, status)` |
| 定位原消息 | `messages_conv_seq_uq (conversation_id, seq)` |
| 助手回复查找 | `messages_reply_idx (reply_to_id)` |
| 资料检索 | `material_chunks_content_trgm_idx` |
| 作答幂等 | `attempts_user_submit_key_uq (user_id, submit_key)` |
| 一次作答一条评价 | `evaluations_attempt_uq` |
| 证据不重复 | `learning_evidence_attempt_concept_uq (attempt_id, concept_id, kind) WHERE attempt_id IS NOT NULL` |
| 待复习 | `learning_states_review_idx (user_id, review_due_at)` |
| 时间轴 | `growth_events_user_created_idx (user_id, created_at)` |
| outbox 未投递 | 部分索引 `outbox_undelivered_idx (id) WHERE delivered_at IS NULL` |
| 伙伴匹配 | `learning_intents_match_idx (class_id, concept_id, direction)`，有效意愿部分唯一索引 |
| 待重试消息 | 部分索引 `messages_pending_idx (created_at) WHERE status = 'pending'` |
| 待复习/待验证 | 部分索引 `learning_states_bud_due_idx (user_id, review_due_at) WHERE stage = 'bud'` |

索引决策的前后实测与一次被否决的覆盖索引（两字中文检索 88.6 ms → 1412.5 ms）见 `docs/sql/index-decisions.md`。

中文关键词说明：pg_trgm 对中文同样提取三元组（测试库中 `show_trgm('条件概率')` 返回 5 个三元组），因此 ≥3 字的中文词可以使用 GIN 索引；**两个字**的词短于三元组，只能在本人的消息范围内扫描，正确性仍由 ILIKE 保证。实测计划与耗时见 `docs/sql/explain-results.md`。用户输入的 `%`、`_`、`\` 会被转义。

时间筛选：用户选择的是**自己时区**的自然日，SQL 中写成 `created_at >= (from::date)::timestamp AT TIME ZONE tz AND created_at < ((to::date + 1)::timestamp AT TIME ZONE tz)`，即左闭右开，含起止两天；时区存于 `users.timezone`（默认 Asia/Taipei）。

## 6. 删除、归档与引用保留策略

| 数据 | 策略 |
|---|---|
| 会话 | 用户“删除”= 设置 `archived_at`，不再出现在列表与检索中；消息、引用与证据保留（证据可能引用这些消息） |
| 资料 | 归档 `archived_at`；版本与片段 **不物理删除**（`ON DELETE RESTRICT`），保证旧回答的引用仍可打开 |
| 题目 | 题目归档；题目版本被作答引用，RESTRICT |
| 学习证据 | 修正 = `revoked_at + revoke_reason`，CHECK 要求二者同时存在；状态重新计算并写 `evidence_revoked` 事件 |
| 学习卡 | 每次修订新增 `card_versions`；发布到班级时撤下旧公开版本（`withdrawn_at`），记录保留 |
| 账户 | 个人从属数据随账户 CASCADE 删除；个人数据内部互相引用使用 NO ACTION（语句结束时检查），保证整账户删除能在一条语句内完成；共享的课程目录、公共资料使用 RESTRICT |
| 上次上下文 | `users.last_conversation_id / last_plant_id` 为 `ON DELETE SET NULL` 的软引用 |

## 7. 事务与一致性

- **模型调用在短事务之外**：对话先在事务 1 中保存用户消息与 `pending` 占位，调用模型（可能几十秒）在事务外进行，事务 2 写回答、引用、标签与证据。中断后 `pending` 超时会被标记为“中断，可重试”，重试只能认领 `failed` 状态的消息（并发重试只有一个成功认领）。
- **作答结算**：评价（沙箱执行或模型评分）在事务外完成；事务内 `FOR UPDATE` 锁作答并二次检查，唯一索引兜底并发重复提交；证据、状态、成长事件、outbox 一致提交或一致回滚（测试中用注入故障验证）。
- **并发名额**：触发器对小组行 `FOR UPDATE` 后计数，6 个并发请求争 1 个名额时恰好 1 个成功（测试验证）。
- **outbox**：业务事务内写入，`FOR UPDATE SKIP LOCKED` 批量投递；本项目的投递目标是服务端日志，未接入外部消息系统。
- **本命花互相引用**：planets.natal_plant_id 与 plants 构成环形引用，外键设为 `DEFERRABLE INITIALLY DEFERRED`，并用延迟约束触发器保证本命花属于本星球。

## 8. 权限：行级安全（RLS）与最小权限

应用层过去用 `WHERE user_id = $1` 做隔离，这是“自觉”；本轮把它下沉到数据库，变成“强制”。

### 8.1 两条连接，两种身份

| 连接 | 角色 | 用途 |
|---|---|---|
| `DATABASE_URL` | 表所有者（`postgres`） | 迁移、种子、重置、测试造数；所有者为绕过 RLS 的系统身份 |
| `APP_DATABASE_URL` | `kv_app`（`NOSUPERUSER` / `NOBYPASSRLS` / `NOCREATEDB` / `NOCREATEROLE`） | Next.js 运行时；只授予 `CONNECT` + `public` 的 `SELECT/INSERT/UPDATE/DELETE` 与序列用法，无 DDL 权限 |

角色与授权由 `scripts/security-setup.ts` 幂等创建（与 `sandbox/setup.ts` 同一模式：角色属于集群，授权按库执行），`npm run db:migrate` 会自动调用。

### 8.2 请求级用户上下文

```
authed()  ──runAsUser(user.id)──▶  AsyncLocalStorage
                                      │
q() / withTx()  ──BEGIN; SELECT set_config('app.user_id', $1, true);──▶  RLS 策略判定
```

- `src/db/index.ts` 的 `q()`（单条查询）与 `withTx()`（事务）都会在开始处注入 `app.user_id`；
- 策略统一引用 `kv_current_user_id()`：`nullif(current_setting('app.user_id', true), '')::uuid`，未设置时返回 NULL，策略判定为假 → 0 行；
- 上下文只存在于该请求的异步链上，不会串到别的用户（`AsyncLocalStorage`），连接归还池后由事务级 `set_config` 自动清除。

### 8.3 策略覆盖范围

已启用 RLS（17 张）：

| 分组 | 表 | 策略 |
|---|---|---|
| 对话 | conversations、messages、message_concepts、message_citations | `user_id = 当前用户`（子表通过 `EXISTS messages`） |
| 模型与候选 | model_calls、concept_suggestions | `user_id = 当前用户` |
| 目标与成长 | learning_goals、notes、attempts、evaluations、hint_events、learning_evidence、growth_events | 有 `user_id` 的直接比对；子表通过作答 `EXISTS` |
| 资料 | materials、material_versions、material_chunks、material_concepts | `owner_user_id IS NULL`（公共课程资料）或本人；应用角色不能创建“公共资料” |

尚未启用（表中已注明原因）：

| 表 | 原因 | 计划 |
|---|---|---|
| users、auth_sessions | 登录发生在会话建立之前，此时还没有 `app.user_id` | 由登录流程按 token 白名单访问；不暴露敏感列 |
| subjects、concepts、tasks、task_versions、task_hints | 课程公共目录与题库，`owner` 为空即公共 | 保留应用层 `owner IS NULL OR owner = $1` |
| planets、gardens、plants、learning_states | 班级星系需要跨用户只读（受分享偏好约束） | 见 §9：改由 `fn_class_galaxy` 收口后再启用 |
| knowledge_cards、classes、class_members、sharing_preferences、learning_intents、study_groups、contributions | 班级共享域，跨租户可见 | 班内读由函数/视图收口，后续补策略 |

### 8.4 为什么这样设计

1. **纵深防御**：应用层仍保留 `user_id` 条件；数据库再兜一层，任何漏写条件的查询都只能看到 0 行。
2. **最小权限**：运行时角色没有 DDL、没有 `BYPASSRLS`；即使应用被注入，也改不了表结构、绕不过策略。
3. **与沙箱一致**：SQL 练习沙箱是“另一个库 + 只读角色”，业务库是“同一个库 + 行级策略”，两者都是“用数据库自己的能力限制数据库访问”。
4. **可验证**：`tests/security.test.ts` 以 `kv_app` 连接测试库，覆盖“无上下文看不到任何个人数据 / 只能看自己的 / 越权写入被拒 42501 / 越权更新 0 行 / 公共资料可见而他人类私有资料不可见 / 所有者连接作为对照”。

演示脚本见 `docs/sql/rls.md`。

## 9. 跨用户读：班级星系为什么要单独收口

班级星系是全项目**唯一**需要读别人数据的场景。处理方式有三条路，本项目选择了第三条：

| 方案 | 问题 |
|---|---|
| 给 `kv_app` 直接开放 `planets/learning_states` 的 SELECT | 等于放弃隔离，任何一条查询都能读全班 |
| 应用层 `WHERE share_planet` 过滤 | 越权只差一个漏写的条件 |
| **数据库函数收口**（采用） | 调用者只能拿到函数返回的行，规则写在库里 |

`fn_class_galaxy(p_user, p_class)` 的设计：

- `SECURITY DEFINER`，所有者是表所有者（可穿过 RLS），但**函数内部先校验成员资格**（`class_members`），不是成员直接 `RAISE ... ERRCODE 42501`；
- 只返回「本人」与「`share_planet = true` 的成员」；`share_stages` 决定是否返回花圃细节，未分享者只返回星球名与数量；
- 固定 `SET search_path = public, pg_temp`，防止调用者篡改 `search_path` 注入同名对象；
- 返回聚合好的 `jsonb`（成员 + 班级 + 人数），一次往返，前端直接用。

配套：

| 对象 | 作用 | 关键设计 |
|---|---|---|
| `v_material_citation` | 消息 → 片段 → 版本 → 资料的引用定位 | `security_invoker = true`，继承查询者的 RLS，只能看到自己消息上的引用 |
| `mv_class_stats` | 班级成员数/公开数/最近活跃 | 唯一索引 `mv_class_stats_class_id_uq` 支持 `REFRESH ... CONCURRENTLY`（`npx tsx scripts/refresh-stats.ts`） |

验收：`tests/galaxy-view.test.ts` 覆盖「只返回本人与分享者 / 隐藏人数 / 非成员 42501 / 物化视图刷新」；接口契约见 `docs/api/galaxy.md`。
