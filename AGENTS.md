# AGENTS.md：给 Codex 的项目规则

## 开始任何任务前
1. 先读 `docs/DESIGN.md`。它是唯一的设计依据；题目原文是 `docs/fullstack-challenge.pdf`。
2. 只实现本次提示词指定的阶段，不要提前做后面阶段的内容。
3. 如果发现设计有问题或有更好的做法，**先在报告里提出**，不要擅自偏离设计。

## 技术栈（固定）
Next.js（App Router）+ TypeScript strict、Zod、Prisma + PostgreSQL、Vitest、GitHub Actions、Vercel。
新增任何依赖都要在报告里写明理由；优先使用已有依赖。

## 代码规则
- 分层：`app/api/**/route.ts` 只做解析请求、调用 service、映射响应；业务逻辑在 `src/server/services`；纯计算在 `src/server/domain`（不得 import Prisma 或 Next）；数据库访问只在 `src/server/repositories`。
- 所有外部输入都用 `src/shared/schemas` 中的 Zod schema 校验，对象一律 `.strict()`。
- 类型从 Zod schema 推导，禁止 `any`；必要的类型断言要加注释说明原因。
- 错误统一通过 `src/server/http` 中的错误类型和包装函数返回 DESIGN.md §7 规定的格式，不向客户端暴露堆栈或 SQL。
- 非会员结果必须按白名单构造（DESIGN.md §7.5），不能从完整对象上删字段。
- 需要条件更新、`ON CONFLICT` 的地方用 `prisma.$executeRaw` / `$queryRaw` 的参数化写法，禁止字符串拼接 SQL。
- 时间相关逻辑通过参数注入 `now`，方便测试。

## 数据库规则
- 表结构变更只通过 `prisma migrate dev` 生成迁移；CHECK 约束等 Prisma 不支持的内容手写在迁移 SQL 里。
- 不修改已经提交过的迁移文件。
- 不提交任何密钥；新增环境变量同步写进 `.env.example`。

## 测试规则（基本要求，不是加分项）
- 每个功能都要附带测试，必须包含边界和异常路径，不能只测 happy path。
- **禁止**为了让测试通过而删除、跳过（`.skip`）、放宽断言或修改测试数据去迎合错误实现。测试失败时修实现；如果认为是测试本身错了，在报告里说明理由。
- 交付前必须运行，并在报告中贴出真实结果：
  `npm run lint`、`npm run typecheck`、`npm test`
- 不能运行时（例如本机没有数据库）明确说明，不能声称已通过。

## Git
- 不要执行 `git commit`、`git push`；由人审查后提交。

## 审查者的修改
- 每个阶段结束后，审查者（Claude Code）可能直接修改你写的代码和测试，修改记录在 `docs/reports/<阶段编号>.md` 的「审查与修正记录」一节。
- 开始新阶段前，先阅读上一阶段报告里的这一节，以仓库当前代码为准，不要把审查者改过的地方改回去。如果你认为审查者的修改有问题，在报告里提出理由。
- 如果提示词写明「返工 Px」，只修改指出的问题，修改后重新运行三条命令，并在报告末尾追加「返工记录」一节。

## 每次任务结束时的报告
把报告写入 `docs/reports/<阶段编号>.md`（例如 `docs/reports/P1.md`），同时在对话里给出同样的内容。审查者会直接读这个文件，所以要完整、真实。格式：
1. **完成内容**：改了哪些文件、实现了什么
2. **设计决策**：做了哪些选择、考虑过的替代方案
3. **测试结果**：上面三条命令各自的真实输出末尾（贴原文，放在代码块里，包括通过/失败数量）
4. **偏离与疑问**：与 DESIGN.md 不一致的地方、需要人决定的问题
5. **已知不足**：还没覆盖的边界或风险

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
