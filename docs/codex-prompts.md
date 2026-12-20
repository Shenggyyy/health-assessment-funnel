# 分阶段 Codex 提示词

## 工作流

我分别和 Claude Code、Codex 对话，在两者之间转发（Claude Code 的规则见仓库根目录 `CLAUDE.md`）：

1. 对 Claude Code 说「准备 Px」，它检查仓库状态，给出该阶段要交给 Codex 的提示词（以本文件为基础，必要时补充）。
2. 把提示词复制给 Codex。Codex 完成后把报告（含测试输出原文）写到 `docs/reports/Px.md`。
3. 对 Claude Code 说「Px 做完了」。它亲自运行 lint、typecheck、test，并对照 DESIGN.md 验收。
4. 不通过：Claude Code 给出「返工 Px」指令，复制给 Codex，再回到第 3 步（最多 2 轮）。
5. 通过：Claude Code 汇报并给出 commit message，我确认后它执行 `git commit`。

时间安排（2 天）：
- 第 1 天：P-1 → P0 → P1 → P2 → P3
- 第 2 天：P4 → P5 → P6

账号准备（P6 才用到，可以晚点）：Supabase、Vercel，都用 GitHub 登录即可。

---

## P-1 环境准备（约 15–30 分钟）

> 当前流程下由 Claude Code 自己完成（见 CLAUDE.md），以下提示词仅在需要交给 Codex 时使用。

```
你在我的 Windows 电脑上工作，项目目录是当前仓库。本次只做环境准备，不写任何项目代码。

1. 检查并报告这些工具是否已安装及版本：node、npm、git、docker、docker compose。
2. 如果没有 Node.js 或版本低于 20：用 winget 安装 Node.js LTS（winget install OpenJS.NodeJS.LTS），装完后重新检查版本。
3. 如果没有 Docker：用 winget 安装 Docker Desktop（winget install Docker.DockerDesktop）。安装需要管理员权限，可能还需要启用 WSL2 和重启电脑。遇到需要我手动点击或重启的步骤，停下来告诉我具体要做什么，不要反复重试。
4. Docker 可用后，运行 docker run --rm hello-world 验证。
5. 把检查结果写进 docs/reports/P-1.md（每个工具的版本，或者还差哪一步需要我手动完成）。
```

---

## P0 项目脚手架 + CI（约 1 小时）

```
请先完整阅读 AGENTS.md 和 docs/DESIGN.md（尤其 §2、§3、§9），以及题目原文 docs/fullstack-challenge.pdf。本次只做阶段 P0：项目脚手架。

要求：
1. 在当前仓库根目录初始化 Next.js（App Router、TypeScript strict、ESLint、src/ 目录），不要创建嵌套子目录。仓库里已有 AGENTS.md、docs/、README.md，必须保留；如果 create-next-app 因目录非空而拒绝，就先在临时目录生成，再把文件移到仓库根目录。
2. 安装并配置：Prisma、@prisma/client、Zod、Vitest；加 Prettier。
3. 按 DESIGN.md §3 建好目录骨架（可以先放空的 index 文件）。
4. docker-compose.yml：Postgres 16，同时提供开发库和测试库（例如 health_dev、health_test）。
5. .env.example：DATABASE_URL、DIRECT_URL，以及测试用的 TEST_DATABASE_URL，写清用途注释。
6. package.json scripts：dev、build、start、lint、typecheck（tsc --noEmit）、test（Vitest 运行全部）、test:unit、test:integration、db:migrate、db:seed、db:reset。
7. 实现 GET /api/health（暂时只返回 { status: "ok" }，P1 再加数据库检查），并写一个测试。
8. .github/workflows/ci.yml：push 和 PR 时运行；使用 Postgres service container；步骤为安装依赖 → prisma generate → 迁移（P1 之后才有迁移，现在先让该步骤在没有迁移时也能通过）→ lint → typecheck → test。
9. 仓库里已有 .gitignore，在它基础上补充即可，不要删除已有规则。

交付前运行 npm run lint、npm run typecheck、npm test，并按 AGENTS.md 的格式报告。
```

## P1 数据库 Schema 与迁移（约 1.5 小时）

```
阅读 docs/DESIGN.md §5。本次只做阶段 P1：数据库。

要求：
1. 按 §5.1 编写 prisma/schema.prisma：6 张表、3 个枚举、所有外键、唯一约束、索引；数据库列名 snake_case（@map/@@map），TS 侧 camelCase。
2. 生成初始迁移，并在迁移 SQL 中手写 §5.2 的全部 CHECK 约束。
3. src/server/db.ts：Prisma client 单例（避免 Next.js 开发热更新时重复创建连接）。
4. tests/helpers：测试数据库工具，提供「清空所有表」函数；Vitest 配置让集成测试使用 TEST_DATABASE_URL，并在测试前自动执行迁移。
5. 写集成测试验证数据库约束真实生效：(session_id, question_key) 重复插入失败、assessments.session_id 重复失败、payments.idempotency_key 重复失败、违反 CHECK（例如 age = 17）失败。
6. /api/health 增加数据库连通检查（db: "ok" / "error"）。
7. 更新 CI，使其执行 prisma migrate deploy。

不要写任何业务 API。交付前运行三条命令并报告。
```

## P2 问题目录、校验与健康算法（约 2 小时）

```
阅读 docs/DESIGN.md §4、§6、§7.5（toPreview 部分）、§9.1。本次只做阶段 P2：纯 domain 层，不碰数据库和路由。

要求：
1. src/server/domain/questions.ts：按 §4 定义问题目录（key、step、kind、Zod schema），导出「按 key 校验单个答案」「校验 core 答案是否齐全」的函数。
2. src/shared/schemas：PATCH 请求体、pay 请求体的 Zod schema；preview 和 full 两个响应 schema（strict）。数值规则严格按 §6.3。
3. src/server/domain/assessment.ts：按 §6.1 实现 computeAssessment(input, now)，按 §6.2 实现跨字段校验；纯函数，确定性输出。
4. src/server/domain/result-view.ts：toPreview(assessment) 按白名单构造；toFull(assessment, subscription)。
5. src/server/domain/access-policy.ts：hasActiveSubscription(subscription, now)。
6. tests/unit：覆盖 §9.1 的全部条目。已知值测试请在测试注释里写出手算过程（例如 female, 28 岁, 165cm, 68.5kg, light → BMI 25.2，BMR 1415，TDEE 1946，lose 时 dailyCalories 1450，17 周）。边界值优先用 it.each 表驱动。

交付前运行三条命令并报告。报告中单独列出：你认为 §6 算法里有没有不合理或会导致边界问题的地方。
```

## P3 会话、分步保存与进度恢复 API（约 3 小时）

```
阅读 docs/DESIGN.md §7（总则、7.1、7.2、7.3）和 §9.2。本次只做阶段 P3。

要求：
1. src/server/http：AppError 及各错误码；withErrorHandling 包装函数；parseJsonBody（检查 Content-Type → 415，读取时限制 16KB → 413，JSON 解析失败 → 400，再走 Zod → 422）；sessionId 的 UUID 校验 → 400；统一添加 Cache-Control: no-store。
2. 实现 POST /api/sessions、GET /api/sessions/[sessionId]、PATCH /api/sessions/[sessionId]/answers，分层遵守 AGENTS.md。
3. PATCH 的写入必须严格按 §7.3：同一事务中，答案用 INSERT ... ON CONFLICT ... DO UPDATE ... WHERE quiz_answers.client_seq < EXCLUDED.client_seq（参数化 raw SQL），会话进度用条件 UPDATE。响应中区分 applied 和 ignored。
4. tests/integration：覆盖 §9.2 的全部条目。并发测试用 Promise.all 同时发多个请求；「同题并发、最大 seq 获胜」要多跑几轮（例如打乱顺序 10 次）确认稳定。

交付前运行三条命令并报告。报告中说明：并发正确性靠什么保证，以及你的测试如何证明这一点。
```

## P4 提交计算、结果鉴权与 /pay（约 3 小时）

```
阅读 docs/DESIGN.md §7.4、§7.5、§7.6、§9.3、§9.4。本次只做阶段 P4。

要求：
1. POST /api/sessions/[sessionId]/submit：按 §7.4 实现，包括幂等和并发重复提交（依赖 assessments.session_id 唯一约束，冲突时读取已有结果）。core 答案快照写入 assessments 的强类型列。
2. GET /api/sessions/[sessionId]/result：按 §7.5 实现，使用 P2 的 toPreview/toFull 和 access-policy；返回前用响应 schema 校验。
3. POST /api/pay：按 §7.6 实现，包括幂等键的三种情况和有效期延长规则；在 next.config 中配置 rewrite，使 POST /pay 指向 /api/pay。
4. tests/integration 覆盖 §9.3；tests/e2e 写 API 级端到端测试覆盖 §9.4（完整 funnel → preview → pay → full；并发提交只产生一条 assessment）。
5. 非会员测试必须对整个响应 JSON 字符串断言不包含任何受保护的键名。

交付前运行三条命令并报告。
```

## P5 前端 Funnel（约 4 小时）

```
阅读 docs/DESIGN.md §1（竞品观察）和 §8。本次只做阶段 P5：前端，不改后端接口（如果发现接口不好用，在报告里提出，不要直接改）。

要求：
1. 移动端优先的单页 funnel：欢迎页 → 按 §4 的 8 道题逐屏作答（中间穿插 2 个说明页）→ 分析中过渡页 → 结果页。顶部进度条 + 章节名。
2. 会话与进度恢复按 §8：首次作答时创建 session，sessionId 存 localStorage；刷新或重新打开时恢复到 currentStep；clientSeq 从 maxClientSeq + 1 继续。
3. 每题保存失败时显示错误并可重试；数值题有前端范围校验和行内错误提示，但以后端返回的 422 为准展示。
4. 结果页：preview 显示可见数据 + 模糊的占位曲线（占位数据前端硬编码，不来自接口）+ 付费弹窗（按钮标注「模拟支付（演示）」，调用 /api/pay，idempotencyKey 用 crypto.randomUUID()）；支付成功后重新获取结果并展示完整数据和真实体重曲线。
5. 视觉：干净、温和、可信（统一的配色和字号、足够留白、按钮状态清晰）；不得编造用户数量、评价或媒体背书；页脚放健康免责声明。
6. 不需要为 UI 写大量测试；如果时间允许，加一个 Playwright 冒烟测试走完整个 funnel，但不要放进 npm test（单独的 npm run test:ui）。

交付前运行三条命令并报告，并说明如何在本地手动走一遍流程。
```

## P6 部署准备、种子数据与文档（约 2 小时）

```
阅读 docs/DESIGN.md §9.5、§10。本次只做阶段 P6。

要求：
1. prisma/seed.ts：按 §10 创建两个固定 UUID 的演示 session（已支付 / 未支付，均已提交），可重复执行不报错。
2. Prisma 配置 DATABASE_URL + DIRECT_URL 以适配 Supabase 连接池；确认 Vercel 构建命令会执行 prisma generate 和 prisma migrate deploy。
3. README.md（中文），包括：项目简介与线上地址（留占位）、技术栈、本地启动步骤、环境变量说明、一键测试与 CI 徽章、API 文档（每个接口的方法、路径、请求/响应示例、错误码）、cURL 演示脚本（创建 → 保存 → 提交 → 查结果 → 支付 → 再查结果）、两个演示 sessionId、测试覆盖说明（覆盖了什么、为什么、没覆盖什么及原因）、设计取舍（引用 DESIGN.md §5.3）、AI 复盘章节标题（内容由我自己写）。
4. docs/schema.md：用 Mermaid erDiagram 画出 6 张表及关系。
5. 额外提供 docs/postman_collection.json（可选，时间不够就只要 cURL）。

交付前运行三条命令并报告，并列出部署时我需要手动在 Supabase / Vercel 上做的步骤清单。
```
