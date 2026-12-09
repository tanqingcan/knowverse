# 知屿 KNOWVERSE：星球花园式个人学习智能体

> 在自己的星球上，养出属于你的花。

《数据库系统概论》大作业。正式报告题目：《知屿 KNOWVERSE：基于学习记录与关系数据库的个人学习助手》。

每个学习者拥有一颗星球：学科是花圃，知识点是植物，学习目标是探索路线。向导“星灯”结合你的目标、近期对话和资料回答问题（引用资料版本与页码），所有问答可以按关键词、日期和知识点检索并定位回原消息；植物只会因为真实的学习证据成长——提问、笔记、引导练习、独立作答，以及没做过的独立变式题。

## 功能一览

| 层级 | 功能 | 状态 |
|---|---|---|
| P0 课程必选 | 登录 / 演示账号、开场、个人星球 | 已实现 |
| | 个性化答疑（上下文、资料引用、知识点候选标签、失败重试） | 已实现 |
| | 会话列表；历史问答组合检索（关键词 + 日期 + 知识点 + 学科、分页、高亮）；定位原消息并继续提问 | 已实现 |
| | 数据持久化、权限隔离、基础异常处理 | 已实现 |
| P1 优先增强 | 资料温室（TXT / MD / 文本 PDF / PPTX 正文及备注提取，版本，分块，候选概念，引用定位） | 已实现 |
| | 薄弱点练习（诊断、选题理由、提示记录、SQL 只读沙箱判题、选择 / 数值 / 开放题） | 已实现 |
| | 花朵成长与依据、证据修正、成长时间轴与回放 | 已实现 |
| P2 | 班级邀请码与分享偏好、互补匹配、限额小组、提问／讲解／复核、结题成果卡、个人修订与按班发布和撤下 | 已实现，[双账号演示](docs/demo-scripts.md#班级共学双人演示) |

界面：3D 绘本微缩花园（React Three Fiber，固定 3/4 俯视角、有限拖动）+ 无 WebGL 时的静态绘本场景；花园模式 / 专注学习模式；桌面与手机布局；低动效；键盘可达。设计说明见 `docs/visual-redesign.md`，截图见 `docs/screenshots/ui/`。

## 快速开始

需要：**Node.js 20 或 22**、**PostgreSQL 16**（推荐 Docker Desktop）。

```bash
# 1. 配置
cp .env.example .env            # Windows PowerShell：Copy-Item .env.example .env

# 2. 启动数据库（Docker Desktop）
docker compose up -d

# 3. 安装依赖（使用锁文件）
npm ci

# 4. 建表、创建 SQL 练习沙箱、写入演示数据
npm run db:migrate
npm run db:seed

# 5. 运行
npm run dev                      # 开发模式  http://localhost:3000
# 或
npm run build && npm run start   # 生产模式（课堂展示更流畅）
```

演示账号：`demo / knowverse`（预置历史在界面上标注“预置”）。首页也可以点“体验新旅人开场”，从零走一遍开场流程。演示前运行 `npm run demo:reset` 恢复演示账号的初始状态。

课堂扫码体验使用独立的演示部署。种子数据就绪后运行 `npx tsx scripts/prepare-classroom.ts`，为演示同学发布两套布局。设置 `CLASSROOM_ACCESS_CODE` 为至少 24 位的随机 base64url 字符串，重启后用 `https://演示域名/classroom#邀请码` 生成二维码。扫码访客点击「进入知屿」后获得独立的演示空间，并直接进入演示班宇宙流。开启该入口时，共用演示账号的登录方式关闭。课堂体验实例建议用 `LLM_MODE=demo`，真实资料检索、SQL 执行和数据库写入照常运行。

需要共享展示数据时，可以在独立演示部署中开启 `CLASSROOM_PUBLIC_EXHIBIT=1` 和 `CLASSROOM_READ_ONLY=1`。游客可参观花园、回看教材引用与操作日志，并在 SQL 题里临时试写和格式化。个人会话归档和恢复可在常规账号的书屋中操作。见 [录制路线](docs/demo-scripts.md#课堂展示站录制) 和 [恢复与日志](docs/recovery.md)。

**权限在数据库里**：第 4 步的迁移会创建应用角色 `kv_app` 并授予最小权限，应用通过 `.env` 的 `APP_DATABASE_URL` 以该角色连接；`drizzle/0014_rls.sql` 为 18 张表启用行级安全策略，请求进入时在事务内写入 `app.user_id`，越权读写由 PostgreSQL 直接拦截。演示命令见 `docs/sql/rls.md`，设计说明见 `docs/database-design.md` §8。不配置 `APP_DATABASE_URL` 时应用回退为 `DATABASE_URL`（所有者），功能正常但数据库层隔离不生效。

不用 Docker 时：安装 PostgreSQL 16，按 `.env` 中的 `DATABASE_URL` 创建数据库 `knowverse`；`ADMIN_DATABASE_URL` 需要能创建角色与数据库的账户（用于建立只读 SQL 沙箱 `knowverse_sandbox` 与角色 `kv_sandbox`，以及创建运行角色 `kv_app`）。若没有这个权限，迁移会提示，SQL 题会显示“沙箱未配置”，其它功能不受影响；也可以由管理员手动执行 `sandbox/setup.ts` 与 `scripts/security-setup.ts` 中的步骤。

## 配置大模型（可选）

默认 `LLM_MODE=demo`：**不调用任何模型**，回答来自固定演示逻辑与真实的资料检索结果，界面与数据库都标注为演示；消息、引用、标签、证据仍然真实写入。

真实模式（OpenAI 兼容的 Chat Completions 接口）：

```ini
LLM_MODE=live
LLM_BASE_URL=https://api.deepseek.com/v1
LLM_API_KEY=sk-...                           # 只在服务端读取
LLM_MODEL=deepseek-flash                   # 当前对应 DeepSeek-V4.1-Flash-1017
LLM_TIMEOUT_MS=45000
LLM_TOOL_CALLING=true                        # 服务商不支持 function calling 时改为 false
```

修改后重启服务。真实模式下调用失败会显示错误与“重试”。配置示例采用 DeepSeek-V4.1-Flash-1017，服务端教材答疑复测见 [Flash 复测](docs/retrieval.md#flash-复测)。

教材检索结合词法、知识点片段和可选的本地 BGE 向量。已有资料运行 `npm run rag:index` 回填，服务器可用 `npm run rag:index -- --watch` 持续补齐。见 [资料检索与 RAG](docs/retrieval.md)。

正式环境可在空白库初始化前设置 `SEED_DEMO_DATA=false`。学生资料按账号隔离，`UPLOAD_DIR` 应指向服务器的持久目录，与数据库一起备份。见 [学生私有资料与原文件](docs/retrieval.md#学生私有资料与原文件)。

## 常用命令

| 命令 | 作用 |
|---|---|
| `npm run dev` / `build` / `start` | 开发 / 构建 / 生产运行 |
| `npm run db:migrate` | 执行 `drizzle/` 中的 migration，并创建 SQL 沙箱 |
| `npm run db:seed` / `demo:reset` | 写入课程目录、公共资料、题库；重建演示账号 |
| `npm run db:reset` | 清空本地业务库并重新 migrate + seed（只允许 localhost） |
| `npm run db:backup` / `db:restore` | 备份业务库和原始资料，恢复到全新的数据库与上传目录，[操作和验收](docs/recovery.md) |
| `npm run db:generate` | 修改 `src/db/schema.ts` 后生成新的 migration |
| `npm test` | 集成测试（自动使用独立的 `knowverse_test` 库） |
| `npm run memory:install` | 旧库补救：手动安装 C5 记忆扩展（新库由迁移 0030 自动完成） |
| `npm run eval:memory` | 独立账号的真实模型跨会话记忆验收 |
| `npm run eval:textbooks` | 20 道教材题的页码级检索评测，可选运行真实答疑 |
| `npm run search:install` | 旧库补救：手动安装 C3 倒排索引（新库由迁移 0030 自动完成） |
| `npm run bench:search` | 独立库4万条模拟消息、50条历史检索评测 |
| `npm run bench:history` | 先运行 bench 准备数据，再对照知识点查询：owner/kv_app、冷热、并发1/4 |
| `npm run bench` | 独立本机库、4万条合成消息、五类查询 P50/P95 与执行计划 |
| `npm run explain` | 在独立库 `knowverse_bench` 生成模拟数据并输出 `docs/sql/explain-results.md` |
| `npm run docs:diagrams` | 重新生成 E-R 图与关系模式图（需要 Python 3 与 Graphviz） |
| `npm run security:audit` | 6 项安全自查（角色、RLS、沙箱、口令、.env、SQL 拼接） |
| `npm run demo:integrity` / `demo:grants` | 完整性违约演示 / 授权与视图机制演示 |
| `npm run maintenance` | 存储过程夜间维护（游标 + 动态 SQL + INOUT 报告） |
| `npm run bench:batch` / `bench:physical` / `bench:hash` | 批处理、聚簇、HASH 索引对比实验 |
| `npm run docs:keys` | 候选键清单（生成 `docs/schema/candidate-keys.md`） |
| `node tests/e2e/demo-flow.mjs` | 浏览器端到端冒烟（需另行安装 Playwright） |

## 目录

```
src/
  app/                 页面（/、/welcome、/space）与 API（/api/*）
  components/          world/（3D 花园、角色、静态绘本场景）、space/（应用框架与面板）、原创插画
  db/                  Drizzle 模式与连接
  server/              业务逻辑：chat、history、materials、practice、growth、world、classes、agent/
drizzle/               migration（0000 由 drizzle-kit 生成，0001 手写约束与触发器）
sandbox/               SQL 练习数据集与只读沙箱创建
scripts/               migrate / seed / reset / explain
seed/materials/        原创演示资料（MD、PPTX、PDF、TXT、扫描件示例）
tests/                 Vitest 集成测试与 e2e 冒烟脚本
docs/                  报告草稿、E-R 图、关系模式图、数据库设计、智能体、SQL、测试、演示脚本
```

## 文档

| 文档 | 内容 |
|---|---|
| `docs/report-draft.md` | 实验报告草稿（需求分析、概要设计、详细设计、数据库与规范化、实现、测试、总结） |
| `docs/er/` | 教材风格 E-R 图（总览 + 4 张局部图） |
| `docs/schema/` | 关系模式图（由数据库目录生成） |
| `docs/database-design.md` | 实体边界、关系模式、函数依赖与范式、索引、删除策略、事务 |
| `docs/llm-assisted-design.md` | 大模型辅助数据库设计记录（待团队审阅） |
| `docs/retrieval.md` | 资料提取、分块、状态与C2验收说明 |
| `docs/memory.md` | C5记忆提议、去重、过期、会话摘要与验收 |
| `docs/agent.md` | 智能体结构、工具定义、提示词、成长规则 |
| `docs/sql/core_queries.sql` · `explain-results.md` | 核心 SQL 与 EXPLAIN ANALYZE |
| `docs/test-report.md` · `docs/test-evidence/` · `docs/screenshots/` | 测试用例、实际结果、截图 |
| `docs/briefings/KNOWVERSE数据库阶段汇报.docx` | 带截图、关系图、流程图、性能图与讲解的阶段汇报文档 |
| `docs/database-progress-briefing.md` · `docs/sql/history-optimization.md` | 下周数据库阶段汇报提纲与同数据性能对照 |
| `docs/qa-checklist.md` · `docs/release.md` | 12 条验收、CI 与发布/回滚步骤 |
| `docs/sql/sandbox.md` · `docs/sql/bench-results.md` | 沙箱边界、安全/等价用例、五类查询实测 |
| `docs/visual-pages.md` · `docs/screenshots/ui/b1-comparison.md` | 四页视觉讲解素材、真实历史版本对比 |
| `docs/visual-redesign.md` | 视觉与交互重构：构图、色板、材质、资产完成度、两种模式、动画、性能、限制 |
| `docs/demo-scripts.md` | 三分钟版、八分钟版、30 秒宣传流程 |
| `docs/requirements-matrix.md` | 作业要求—实现位置—验证证据 |
| `docs/features-explained.md` | **功能说明书**：每个功能的意义、用到的知识、例子与演示命令 |
| `docs/schema/normalization-analysis.md` | **范式分析**：核心关系函数依赖复核、条件唯一性与受控冗余边界 |
| `docs/schema/candidate-keys.md` | 候选键清单（`npm run docs:keys` 自动生成） |
| `docs/course-mapping.md` | 课堂第 4/5/7/8 章与动态 Web 的逐章对照 |
| `docs/team-template.md` | 团队分工模板（由团队填写） |

## 已知限制

- 班级星系使用 **2D SVG 星图**，个人花园为 3D；3D 多球环绕场景属于后续工作，当前不宣称已完成。
- 教材向量当前在授权范围内做精确比较。历史检索使用 C3 中文倒排索引（迁移 `0030` 自动建表/回填，两字关键词走词项 B-tree）；旧库可运行 `npm run search:install` 补救。见 `docs/sql/search-handoff.md`。
- 演示模式的回答只覆盖少数主题（LEFT JOIN、内连接、条件概率、贝叶斯、范式、分组聚合），其它问题会如实说明并列出检索到的资料片段。
- 开放题在演示模式下按关键词规则评价，会误判；界面已注明。
- 扫描件只提示需要 OCR，没有内置 OCR；Word、Excel 等类型只保存元数据。
- 3D 在无 GPU 的环境中较慢，可在“设置”切换为“静态绘本”。3D 只在软件渲染下测试过，未在真实 GPU / 真机上测帧率。
- outbox 的投递目标是服务端日志，没有接入外部通知。
- 成长阶段是产品规则，不是对掌握程度的测量；本项目没有做用户实验。

## 素材与版权

植物、角色、道具、场景均为本项目程序化生成的原创 3D 模型与 SVG 插画（未使用外部模型或贴图）；演示资料为原创文本。未使用外部图片、影视或商品形象，也未引用任何译本文案。“小王子式星球与玫瑰”只作为叙事气质的参考。
