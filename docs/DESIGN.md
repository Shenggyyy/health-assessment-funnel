# 健康测评 Funnel：后端设计文档

> 这是本项目的唯一设计依据。实现时如果发现设计有问题，先在报告里提出，不要擅自偏离。
> 需求原文见题目 PDF；本文是对它的工程化落地。

## 0. 目标与约束

- 时限：2 天。优先级：**后端正确性 + 测试 > 部署可演示 > 前端体验 > 加分项**。
- 题目评分五项：后端功底、DB 设计、逻辑闭环、测试与质量、AI 效率。
- 必须交付：公网可访问的 funnel、`/pay` 的 cURL 示例、一个已支付的测试 sessionId、GitHub 仓库（README + API 文档）、自动化测试（一键运行，接 CI）、Schema 图、AI 使用复盘。
- 交付方式（只有题目的在线版写了，PDF 里没有）：从题目发布起 48 小时内（约 2026-12-22 15:00 前），把交付物发到在线文档列出的 4 个邮箱；交付文档命名为 `【姓名】_全栈挑战_YYYYMMDD`。邮件由本人发送；交付文档的整理见 `docs/codex-prompts.md` 的 P7。

## 1. 竞品数据流观察（BetterMe Pilates funnel，2026-12-20 两次实测）

- 第一次实测：走完全部问题，停在「输入邮箱」页。使用虚构数据：女，28 岁，165 cm，68 kg，目标 60 kg。
- 第二次实测：由 Codex 在浏览器里完成，原始记录只留在本地 `docs/competitor/`。走到首次出现订阅报价为止，没有购买，所以**没有观察到会员端实际返回什么**。

**流程形态**
- 首页选择年龄段之后，URL 才出现 `order=<uuid>`，cookie 才出现 `session_uuid`，后续页面一直复用这个值。从前端只能确认这个标识什么时候出现、怎样复用，**无法确证服务端什么时候创建会话**。
- 约 35 步，分为 My Profile / Activity / Lifestyle & Habits / Nutrition / Almost There 几个章节，顶部显示章节名。
- 问题之间穿插「激励/说明页」（只有文案和 CONTINUE，不产生数据）。
- 题型三种：
  1. 单选：点选项后**自动进入下一步**；
  2. 多选：「Choose all that apply」+ NEXT STEP，且有互斥的「None of the above」；
  3. 数值输入：身高支持 ft/in 与 cm 切换，页面给出合法范围提示（"Please, enter a value from 3 ft to 7 ft 11 in"），并要求勾选健康数据处理授权。
- 该 flow 面向女性，不问性别；内部是否预设为 female，从前端无法确认。

**身体数据与即时反馈（最后一个章节 Almost There）**
- 顺序：身高 → 当前体重 → 目标体重 → 年龄。合法范围：身高 90–243 cm，体重与目标体重 25–300 kg；年龄低于 18 显示「You are not eligible」。
- 身高页必须勾选健康数据处理授权才能继续。
- 输入当前体重后**立即在页面上显示 BMI**（"Your BMI is 25 which is considered normal"）。
- 目标体重有即时提示：低于 BMI 18.5 对应体重时提示「Low weight alert」，并给出该身高的正常体重区间（51–68 kg）；目标比当前更重时提示「gain 18%」，**不会因为与「减重」目标矛盾而拦截**。
- 年龄、身高等每个数值题下方都有一句「为什么问这个」的解释。

**提交后（免费可见部分）**
- 「Analyzing your answers」进度动画（约 20 秒，按章节逐个打勾）。
- 「wellness profile」：BMI 数值与刻度条（15 / 18.5 / 25 / 30 / 40），以及体型、生活方式、活动水平、代谢类型等标签。
- 预测预览：第一次实测显示「前 7 周可减 2.8 kg」，曲线只画到第 7 周和终点目标。第二次实测的输入不同，显示前 6 周的减重量就覆盖了整个目标差额。两次都**没有给出具体达成日期**，也没有每日热量和逐周明细。两个样本推不出竞品计算周期的规则。
- 画像之后的路径（第二次实测）：近期重要活动题 → 背书页 → 输入邮箱 → 输入姓名 → 四周计划示意图（页面注明仅为示意）→ 订阅页。订阅页有 3 个套餐（一周试用 / 四周 / 十二周）、约 10 分钟的倒计时、已自动应用的优惠码和自动续费说明。
- 问卷完成后 `localStorage.quiz_progress` 被清空，并上报 `questionnaire_capture`，推测答案在完成时一次性提交到服务端。

**持久化方式**（第一次实测的观察，第二次没有复核）
- 答案保存在浏览器 `localStorage.quiz_progress`，结构分两块：
  - `answers.required`：**有稳定命名的核心字段**（gender、goalType、fitnessLevel、bodyZones、dietId、preferredMeasureSystem 等），是后续计算真正要用的；
  - `answers.extra`：`{ 问题ID: 选项ID | 选项ID[] }`，用于营销/个性化的大量附加问题。
- 每一步只向后端发送埋点（`/api/monitoring/otel/metrics/user_changed_onboarding_step_N`），未观察到逐步保存答案的接口。由此推测进度恢复依赖本地存储，换设备就会丢失。

**对我们设计的启发**
1. 沿用「核心字段 + 可扩展附加字段」的思路：核心字段有严格类型校验，附加问题不需要改表就能新增。
2. 比竞品更进一步：**每一步同步到服务端**（题目要求），进度跨设备可恢复，前端只在本地保存 sessionId。
3. 会话在用户第一次作答时创建，避免空会话堆积。这是我们自己的选择，不依赖对竞品的推断。
4. 数值输入在前后端都做范围校验，后端是最终防线。
5. **免费层与付费层的分界是我们自己的判断，不是照搬竞品**。竞品免费层已经给出 BMI、画像标签和大致的减重周期，会员端返回什么没有观察到。我们免费展示 BMI、分类和用户自己填写的体重与目标；达成日期、周数、每日热量、BMR/TDEE、每周速度和预测曲线一起锁定。理由有两个：一是题目要求非会员「隐藏具体的预测曲线数据」；二是只要给出「周数 + 减重量」，就能反推出每周速度和整条曲线，所以这几个字段必须一起锁。
6. 竞品不拦截「减重但目标更重」，我们在提交时做跨字段校验（§6.2），比竞品更严格；前端可以像竞品一样做即时提示。
7. 竞品的倒计时、优惠码、未经核实的用户数和背书，我们都不做（§8）；邮箱和姓名收集不在本次范围内（§11）。

## 2. 技术栈

| 层 | 选择 |
|---|---|
| 框架 | Next.js（App Router）+ TypeScript（strict），前后端同一个项目 |
| 校验 | Zod（请求校验 + 类型推导，前后端共享 schema） |
| ORM / 迁移 | Prisma + PostgreSQL |
| 数据库 | 线上 Supabase Postgres；本地与 CI 用 Docker Postgres |
| 测试 | Vitest（单元 + 集成 + API 级端到端）；Playwright 为可选的 UI 冒烟测试 |
| CI | GitHub Actions（Postgres service container） |
| 部署 | Netlify（第 1 天即上线；Vercel 注册卡在人工审核，见 §10） |

## 3. 目录结构与分层

```
src/
  app/
    (funnel)/...              # 前端页面
    api/**/route.ts           # 路由层：只做解析请求、调用 service、映射响应
  server/
    domain/                   # 纯函数，无 IO：问题目录、健康算法、访问策略、结果视图
      questions.ts
      assessment.ts
      access-policy.ts
      result-view.ts
    services/                 # 业务编排 + 事务
      session.service.ts
      assessment.service.ts
      payment.service.ts
    repositories/             # 所有数据库访问（含 raw SQL）
    http/                     # 统一错误、handler 包装、请求体解析与限制
    db.ts                     # Prisma client 单例
  shared/
    schemas/                  # Zod schema（API 请求/响应、答案）
    types/                    # 由 schema 推导的类型
prisma/
  schema.prisma
  migrations/
  seed.ts
tests/
  unit/  integration/  e2e/  helpers/
```

规则：路由层不写业务逻辑；domain 层不依赖 Prisma 和 Next；所有数据库访问只在 repositories 层。

## 4. 测评问题目录

问题定义写在代码里（`src/server/domain/questions.ts`），不放数据库（2 天内不需要后台配置问题）。每个问题包含：`key`、`step`、`kind`（core / extra）、`type`、Zod 校验 schema。

| step | key | kind | 类型与取值 | 说明 |
|---|---|---|---|---|
| 1 | `sex` | core | `female` \| `male` \| `other` | 算法需要 |
| 2 | `goal` | core | `lose` \| `maintain` \| `gain` | |
| 3 | `activityLevel` | core | `sedentary` \| `light` \| `moderate` \| `active` | 即「运动频率」：几乎不运动 / 每周 1–2 次 / 3–4 次 / 5 次以上 |
| 4 | `age` | core | 整数，18–80 | |
| 5 | `heightCm` | core | 数值，120–230，最多 1 位小数 | |
| 6 | `weightKg` | core | 数值，30–300，最多 1 位小数 | |
| 7 | `targetWeightKg` | core | 数值，30–300，最多 1 位小数 | 跨字段校验见 §6.2 |
| 8 | `focusAreas` | extra | 多选：`belly` `arms` `legs` `back` `glutes`，或 `none`（与其他互斥），1–5 项 | 演示扩展性；不参与计算 |

所有 core 字段在提交时必须齐全；extra 字段可选。API 只接受公制单位，英制换算如果做也只在前端。

## 5. 数据库设计

表名、列名用 snake_case（Prisma 用 `@map` / `@@map`）。主键统一 UUID。时间统一 `timestamptz`。

### 5.1 表

**users**：匿名用户（以后可加邮箱登录）
- `id` uuid PK
- `created_at`

**quiz_sessions**：一次测评
- `id` uuid PK（即对外的 sessionId，随机生成、不可猜）
- `user_id` uuid FK → users，索引
- `status` enum `session_status`：`in_progress` | `completed`
- `current_step` int，默认 0
- `max_client_seq` int，默认 0
- `created_at`、`updated_at`、`completed_at`（可空）

**quiz_answers**：每道题一行
- `id` uuid PK
- `session_id` uuid FK → quiz_sessions（ON DELETE CASCADE）
- `question_key` varchar(64)
- `value` jsonb
- `client_seq` int
- `created_at`、`updated_at`
- UNIQUE (`session_id`, `question_key`)

**assessments**：计算结果，与 session 一对一
- `id` uuid PK
- `session_id` uuid UNIQUE FK → quiz_sessions
- `algorithm_version` varchar(16)
- 输入快照：`sex` varchar(16)、`age` smallint、`height_cm` numeric(4,1)、`weight_kg` numeric(4,1)、`target_weight_kg` numeric(4,1)、`activity_level` varchar(16)、`goal` varchar(16)
  - `sex`、`activity_level`、`goal` 用 varchar 加 CHECK 限定取值（见 §5.2），不用 Postgres 原生 enum：以后增删选项只需改约束，而原生 enum 不能删除取值。代价是 Prisma 侧类型为 string，写入快照前用 §4 的 Zod schema 收窄。
- 输出：`bmi` numeric(4,1)、`bmi_category` varchar(16)、`bmr` int、`tdee` int、`daily_calories` int、`weekly_rate_kg` numeric(3,2)、`weeks_to_goal` int、`target_date` date、`projection` jsonb
- `created_at`

**subscriptions**：挂在用户上，每个用户一条当前订阅
- `id` uuid PK
- `user_id` uuid UNIQUE FK → users
- `status` enum `subscription_status`：`active` | `canceled` | `expired`
- `plan` varchar(32)
- `current_period_start`、`current_period_end` timestamptz
- `created_at`、`updated_at`

**payments**：支付回调记录（流水）
- `id` uuid PK
- `user_id` uuid FK → users
- `session_id` uuid FK → quiz_sessions（发起支付时所在的测评，可空）
- `subscription_id` uuid FK → subscriptions（可空）
- `idempotency_key` varchar(64) UNIQUE
- `provider` varchar(16)，默认 `mock`
- `amount_cents` int、`currency` char(3)
- `status` enum `payment_status`：`succeeded` | `failed`
- `raw_payload` jsonb
- `created_at`

### 5.2 数据库层约束（迁移里手写 SQL，Prisma 不直接支持 CHECK）

- `assessments`：`age BETWEEN 18 AND 80`、`height_cm BETWEEN 120 AND 230`、`weight_kg` 与 `target_weight_kg BETWEEN 30 AND 300`、`daily_calories > 0`；`sex IN ('female','male','other')`、`activity_level IN ('sedentary','light','moderate','active')`、`goal IN ('lose','maintain','gain')`
- `quiz_sessions`：`current_step >= 0`、`max_client_seq >= 0`
- `quiz_answers`：`client_seq >= 1`
- `payments`：`amount_cents >= 0`

应用层校验是第一道防线，DB CHECK 是最后一道。

### 5.3 关键设计取舍

- **答案按题拆行 + jsonb 值**：新增问题不改表；并发修改不同题目不会互相覆盖（如果整份答案存成一个 jsonb，后写的请求会覆盖先写的）。代价是数据库层无法约束每题的类型，所以由应用层按问题目录校验，且计算所需的核心字段在提交时**快照成强类型列**存进 assessments。
- **订阅挂在用户而不是 session 上**：会员身份属于人，不属于某一次测评。要如实说明的是：现在是匿名模式，`POST /api/sessions` 每次都新建一个 user，所以重新开始的测评暂时继承不到会员。这个结构是为以后接入登录（同一个 user 下有多个 session）预留的，README 里写明这一点。
- **payments 单独成表**：订阅是「当前状态」，支付是「不可变流水」；幂等键放在流水上。
- **assessments 存 algorithm_version 和输入快照**：算法升级后，旧结果仍可解释、可复算。

## 6. 健康评估算法（`src/server/domain/assessment.ts`）

纯函数，输入为校验过的 core 答案和注入的 `now`，输出确定。当前版本 `v1`。

### 6.1 计算

- **BMI** = 体重kg ÷ (身高m)²，保留 1 位小数。分类：<18.5 `underweight`，<25 `normal`，<30 `overweight`，否则 `obese`。
- **BMR**（Mifflin-St Jeor）= 10×体重kg + 6.25×身高cm − 5×年龄 + s，其中 s：male +5，female −161，other −78（两者平均）。四舍五入取整。
- **TDEE** = BMR × 活动系数（sedentary 1.2，light 1.375，moderate 1.55，active 1.725），取整。
- **建议每日摄入 dailyCalories**：
  - lose：TDEE − 500，且不低于安全下限（female 1200，male 1500，other 1350）
  - maintain：TDEE
  - gain：TDEE + 300
  - 结果四舍五入到 10 的倍数。
- **每周变化速度 weeklyRateKg**：lose = min(0.5, 当前体重×1%)；gain = 0.25；maintain = 0。
- **weeksToGoal** = ceil(|目标体重 − 当前体重| ÷ weeklyRateKg)；maintain 时为 0。
- **targetDate** = now 所在日期（UTC）+ weeksToGoal × 7 天，ISO 日期字符串。
- **projection**：从第 0 周到 weeksToGoal 的体重曲线，元素为 `{ week, date, weightKg }`，线性变化，最后一点等于目标体重，体重保留 1 位小数。weeksToGoal ≤ 52 时每周一个点；超过 52 时均匀抽样 53 个点（含首尾）。maintain 时只有第 0 周一个点。

### 6.2 校验规则（单字段规则见 §4，以下是跨字段规则，在提交时执行）

- goal = lose 时，目标体重必须 **小于** 当前体重；
- goal = gain 时，目标体重必须 **大于** 当前体重，且目标 BMI **< 25**（保留 1 位小数后不超过 24.9，让增重目标停在 normal 范围内；BMI 25.0 已经属于 overweight）；
- goal = maintain 时，|目标 − 当前| ≤ 2 kg；
- 任何情况下目标 BMI ≥ 18.5。

违反时返回 422，`details` 指明字段和原因。

所有 BMI 判断（分类和上面的跨字段规则）都基于保留 1 位小数后的 BMI，保证页面上显示的数字、分类和校验结论一致。

### 6.4 已知局限（v1 保留，README 中说明）

- **热量安全下限可能和减重预测矛盾**：goal = lose 时，如果 TDEE − 500 低于安全下限，每日热量取下限，实际的热量缺口小于 500，甚至为负（例如 80 岁、150 cm、久坐的女性，TDEE 998，建议摄入 1200）。v1 仍然按 weeklyRateKg 预测周数，不改算法。前端在「下限生效」时提示用户（见 §8）。
- **显示的每周速度是上限**：weeksToGoal 向上取整，所以曲线的平均速度可能低于 weeklyRateKg，前端文案把它标成「约」或「最快」。

### 6.3 数值输入的统一要求

- 只接受 JSON number：拒绝字符串数字（"70"）、`null`、布尔、数组、对象；
- 拒绝非有限数（`1e309` 解析为 Infinity）、负数、超出范围、超出允许的小数位；
- 请求对象一律 strict：未知字段 → 422；
- 请求体上限 16 KB，超出 → 413；`Content-Type` 不是 `application/json` → 415；JSON 语法错误 → 400。

## 7. API 设计

所有接口前缀 `/api`。成功响应直接返回资源；错误统一为：

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "人类可读说明", "details": [ { "path": "answers.age", "issue": "must be >= 18" } ] } }
```

错误码与状态码：

| HTTP | code | 场景 |
|---|---|---|
| 400 | `INVALID_JSON` / `INVALID_SESSION_ID` | JSON 解析失败 / sessionId 不是 UUID |
| 404 | `SESSION_NOT_FOUND` | |
| 409 | `SESSION_COMPLETED` | 已提交后再修改答案 |
| 409 | `ASSESSMENT_NOT_READY` | 未提交就请求结果 |
| 409 | `IDEMPOTENCY_KEY_REUSED` | 同一幂等键用于不同 session |
| 413 | `PAYLOAD_TOO_LARGE` | |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | |
| 422 | `VALIDATION_ERROR` / `INCOMPLETE_ANSWERS` | 字段非法 / 提交时缺 core 字段（`details` 列出缺失项） |
| 500 | `INTERNAL_ERROR` | 不暴露内部细节 |

所有 `/api/sessions/**` 和 `/api/pay` 响应带 `Cache-Control: no-store`（防止 CDN 缓存差异化结果）。

### 7.1 `POST /api/sessions` 创建测评

请求体：无（或 `{}`）。创建一个 user 和一个 session。
响应 `201`：

```json
{ "sessionId": "uuid", "status": "in_progress", "currentStep": 0, "maxClientSeq": 0, "answers": {} }
```

### 7.2 `GET /api/sessions/{sessionId}` 进度恢复

响应 `200`：

```json
{
  "sessionId": "uuid",
  "status": "in_progress",
  "currentStep": 5,
  "maxClientSeq": 7,
  "answers": { "sex": "female", "goal": "lose", "activityLevel": "light", "age": 28, "heightCm": 165 },
  "completedAt": null
}
```

### 7.3 `PATCH /api/sessions/{sessionId}/answers` 增量保存

请求：

```json
{ "clientSeq": 8, "currentStep": 6, "answers": { "weightKg": 68.5 } }
```

- `clientSeq`：正整数，由前端为每个 session 单调递增（恢复进度时从 `maxClientSeq + 1` 继续）。
- `answers`：1 个或多个已知问题 key；每个值按问题目录校验。
- `currentStep`：可选，0–问题总数。

写入语义（**在一个事务里**）：

0. 先锁住会话行：`SELECT status FROM quiz_sessions WHERE id = $id FOR UPDATE`。不存在 → 404，已完成 → 409 `SESSION_COMPLETED`。
   为什么要加锁：保存和提交（§7.4）必须串行。不加锁的话，可能出现这样的顺序：保存请求检查到「未完成」→ 提交在这时完成 → 保存请求照样写入答案。结果是已完成会话的答案和 assessment 快照对不上。
   代价是同一会话的保存请求会排队执行，但一个会话只有一个用户在答题，可以接受。即使串行，下面的 seq 条件也仍然需要，因为请求到达服务端的顺序本身可能是乱的。
1. 每个答案执行：
   ```sql
   INSERT INTO quiz_answers (...) VALUES (...)
   ON CONFLICT (session_id, question_key) DO UPDATE
     SET value = EXCLUDED.value, client_seq = EXCLUDED.client_seq, updated_at = now()
     WHERE quiz_answers.client_seq < EXCLUDED.client_seq;
   ```
   → 乱序到达的旧请求不会覆盖新值；相同 clientSeq 的重复请求是空操作（幂等）；并发修改不同题互不影响。
2. 会话进度：
   ```sql
   UPDATE quiz_sessions SET current_step = $step, max_client_seq = $seq, updated_at = now()
   WHERE id = $id AND status = 'in_progress' AND max_client_seq < $seq;
   ```

响应 `200`：

```json
{ "applied": ["weightKg"], "ignored": [], "session": { "...同 GET 的结构" } }
```

`ignored` 列出因 clientSeq 过旧而未生效的 key。

### 7.4 `POST /api/sessions/{sessionId}/submit` 提交并计算

以下步骤都在一个事务里执行：

1. `SELECT … FROM quiz_sessions WHERE id = $id FOR UPDATE` 锁住会话行（与 §7.3 的保存请求串行）。不存在 → 404；
2. 已完成 → 返回已有结果，状态码 `200`（幂等）。并发的重复提交被锁排成先后顺序，后到的一方在这一步读到已完成，直接返回已有结果；
3. 在锁内读取答案：缺 core 字段 → 422 `INCOMPLETE_ANSWERS`；跨字段校验失败 → 422 `VALIDATION_ERROR`；
4. 插入 assessment，把 session 改为 completed（`WHERE status = 'in_progress'`）。`assessments.session_id` 的唯一约束保留，作为最后一道防线；
5. 首次成功返回 `201`，响应体与 `GET /result` 相同（按访问权限返回 preview 或 full）。

### 7.5 `GET /api/sessions/{sessionId}/result` 结果（鉴权差异化）

- 未提交 → 409 `ASSESSMENT_NOT_READY`；
- 判断会员：该 session 所属用户存在订阅，`status = 'active'` 且 `current_period_end > now`。

**非会员（preview）**：

```json
{
  "access": "preview",
  "sessionId": "uuid",
  "assessment": {
    "bmi": 25.2,
    "bmiCategory": "overweight",
    "goal": "lose",
    "currentWeightKg": 68.5,
    "targetWeightKg": 60
  },
  "locked": ["targetDate", "weeksToGoal", "dailyCalories", "bmr", "tdee", "weeklyRateKg", "projection"],
  "paywall": { "message": "解锁你的完整计划：目标日期、每日热量建议和体重预测曲线", "payEndpoint": "/api/pay" }
}
```

**会员（full）**：

```json
{
  "access": "full",
  "sessionId": "uuid",
  "assessment": {
    "bmi": 25.2, "bmiCategory": "overweight", "goal": "lose",
    "currentWeightKg": 68.5, "targetWeightKg": 60,
    "bmr": 1415, "tdee": 1946, "dailyCalories": 1450, "weeklyRateKg": 0.5,
    "weeksToGoal": 17, "targetDate": "2027-04-18",
    "projection": [ { "week": 0, "date": "2026-12-20", "weightKg": 68.5 } ],
    "algorithmVersion": "v1", "computedAt": "2026-12-20T08:00:00.000Z"
  },
  "subscription": { "status": "active", "currentPeriodEnd": "2027-01-19T08:00:00.000Z" }
}
```

`locked` 在响应 schema 里定义为固定枚举值组成的数组，只能出现上面这 7 个名字。它是受保护字段名在 preview 响应里唯一允许出现的位置，§9.3 的泄露断言会先把它去掉再检查。

**实现要求**：preview 必须**按白名单从头构造**（`toPreview(assessment)` 只挑允许的字段），不能从 full 对象上删字段。这样以后新增字段默认不会泄露给非会员。preview 和 full 各有一个 Zod 响应 schema（strict），返回前校验。

### 7.6 `POST /api/pay` 模拟支付回调

请求：

```json
{ "sessionId": "uuid", "idempotencyKey": "8–64 位字符 [A-Za-z0-9_-]", "plan": "monthly" }
```

`plan` 可选，默认 `monthly`（999 美分，USD，30 天）。

逻辑（事务内，`$now` 由参数注入）：
1. session 不存在 → 404；
2. 插入 payment（succeeded），使用 `INSERT … ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`。
   - 没有返回行，说明这个幂等键已经存在（包括两个同幂等键的请求并发到达、另一方先插入的情况）：读取已有记录。属于同一 session → 返回原结果 `200`，不重复延长；属于其他 session → 409 `IDEMPOTENCY_KEY_REUSED`。
   - 不能先插入、遇到唯一冲突再捕获：在 Postgres 里，唯一冲突会让整个事务作废，之后的读取都会失败。
3. 新插入成功时，用**一条** upsert 语句延长订阅：
   ```sql
   INSERT INTO subscriptions (...) VALUES (..., 'active', $now, $now + interval '30 days')
   ON CONFLICT (user_id) DO UPDATE SET
     status = 'active',
     current_period_start = CASE WHEN subscriptions.current_period_end > $now
                                 THEN subscriptions.current_period_start ELSE $now END,
     current_period_end = GREATEST(subscriptions.current_period_end, $now) + interval '30 days',
     updated_at = $now;
   ```
   不能先 SELECT 读出到期时间、在应用里算好再写回。否则两笔幂等键不同的支付同时到达时，会读到同一个旧值，结果只延长 30 天（丢失更新）。`ON CONFLICT DO UPDATE` 会锁住冲突行，并基于最新的行值计算，所以两笔支付一定各加 30 天。

响应 `200`：

```json
{ "paymentId": "uuid", "status": "succeeded", "subscription": { "status": "active", "currentPeriodEnd": "..." } }
```

说明：这是模拟回调，不做签名校验，README 中注明（真实场景需校验支付平台签名）。允许在提交测评之前支付。另外配置 Next.js rewrite，使 `POST /pay` 也指向 `/api/pay`（题目原文写的是 `/pay`）。

### 7.7 `GET /api/health`

返回 `{ "status": "ok", "db": "ok" }`，用于部署检查。

## 8. 前端（`src/app/(funnel)`）

前端不计分，但评审会在线上亲自走一遍，所以要**干净、可信、节奏顺畅**，不能是裸表单。

- 移动端优先，一屏一题，顶部进度条和章节名；单选题点选后自动前进；多选题有「下一步」；数值题有单位提示、范围提示和行内错误。
- 参考竞品：数值题下方放一句「为什么问这个」；输入体重后立即显示 BMI（前端本地计算，仅用于提示）；目标体重低于健康下限或与目标方向矛盾时即时提示，并指明应该改目标方向还是改数值。
- 在 3–4 个问题之间穿插 2 个说明页，说明页要**回应上一题的回答**：例如在运动频率之后，解释它如何影响热量估算（介绍 Mifflin-St Jeor 公式和活动系数）；在目标体重之后，复述用户的方向和差额。说明页不计入题数和进度。
- **不编造**用户数量、评价、媒体背书等社会证明；可信感来自清晰的说明、隐私说明和专业的计算解释。
- 首次作答时调用 `POST /api/sessions`，sessionId 存 `localStorage`；页面加载时如果有 sessionId 就 `GET` 恢复到 `currentStep`；404 时清掉并重新开始。
- 每步保存调用 PATCH，`clientSeq` 单调递增；网络失败时提示并允许重试，不丢已填内容。
  - 重试同一次保存时**沿用原来的 clientSeq**。超时的请求结果未知，可能已经写入了；沿用原序号时，如果它已写入，重试就是空操作，而且这次重试不会用旧内容覆盖之后的新编辑。
  - 响应里的 `ignored` 不算失败。
  - 最后一题保存成功后才允许提交；否则提交时可能读不到最后一个答案，返回 422。
- 提交后显示「分析中」过渡页：等真实的提交请求返回，并且至少停留约 2 秒，再进入结果页。不伪造逐项百分比。
- 结果页：非会员显示 BMI 等可见信息，被锁定部分显示占位的模糊曲线（**占位图不含真实数据**，因为接口根本没返回）和付费弹窗。
  - 弹窗列出解锁后能看到的具体内容；按钮明确标注「模拟支付（演示）」，并写明不会扣款或续费。不做倒计时和优惠码。
  - 支付成功后重新请求结果，展示完整曲线（用一个轻量图表库或 SVG 手绘）；支付失败时保留 preview。
  - 订阅过期后回到 preview 时，清除页面上之前显示的完整结果。
- 页脚加健康免责声明：结果仅供参考，不构成医疗建议。
- 会员结果页：goal = lose 且 `dailyCalories − (tdee − 500) > 5`（热量安全下限生效；dailyCalories 四舍五入到整十，最多多出 5，所以不能直接比较 `dailyCalories > tdee − 500`，否则会误报）时，显示提示「你的基础消耗较低，减重速度可能慢于预测，建议咨询专业人士」；每周速度的文案标成「约」或「最快」（§6.4）。
- 界面文案默认中文。

## 9. 测试计划

一键运行：`npm test`（单元 + 集成 + API 端到端）。集成测试连接独立的测试数据库（`DATABASE_URL` 指向 `*_test` 库），每个测试文件前清空表。集成测试直接 import 路由模块的 `GET/POST/PATCH` 函数，传入 `new Request(...)` 调用，不需要启动服务器。

### 9.1 单元测试：算法与校验（`tests/unit`）
- BMI、BMR、TDEE 与手算的已知值一致（至少 male / female / other 各一例）
- 摄入量安全下限生效（低 TDEE 的减重用户）
- 边界：age 17 拒绝 / 18 通过 / 80 通过 / 81 拒绝；heightCm 119.9 / 120 / 230 / 230.1；weightKg 29.9 / 30 / 300 / 300.1
- 非法：缺字段、字符串数字、null、负数、Infinity、超出小数位、未知字段
- 跨字段：lose 但目标更重、gain 但目标更轻、目标 BMI < 18.5、gain 目标 BMI > 25、maintain 超过 ±2 kg
- projection：首点等于当前体重，末点等于目标体重，单调；超过 52 周时恰好 53 个点；注入固定 `now` 时结果确定
- `toPreview`：输出字段集合**严格等于**白名单

### 9.2 集成测试：分步保存与进度恢复（`tests/integration`）
- 创建 → 分多次 PATCH → GET 能恢复全部答案和 currentStep
- 乱序：先 seq=3 再 seq=2 改同一题 → 保留 seq=3 的值，seq=2 出现在 `ignored`
- 重复：同一请求发两次 → 结果不变
- 并发：`Promise.all` 同时修改不同题 → 全部保存；同时修改同一题 → 最大 seq 获胜，与到达顺序无关
- 完成后 PATCH → 409；未知 key / 非法值 → 422；不存在的 session → 404；非 UUID → 400；超大请求体 → 413；错误 Content-Type → 415；坏 JSON → 400

### 9.3 鉴权差异化
- 未提交请求结果 → 409
- 非会员：`access = preview`，并验证以下三点：
  - `assessment` 的键集合严格等于白名单；
  - 把响应去掉 `locked` 字段后序列化为字符串，断言不包含任何受保护键名（`projection`、`dailyCalories`、`targetDate`、`weeksToGoal`、`weeklyRateKg`、`bmr`、`tdee`）；
  - 同一个字符串里不包含这次 assessment 真实的 `targetDate` 日期字符串。
  
  不能直接对整个响应做字符串断言，因为 `locked` 数组本身就合法地列出了这些名字，断言一定会误判（§7.5）。
- 会员：`access = full`，字段完整
- 订阅过期（把 `current_period_end` 改为过去）→ 回到 preview
- 响应头 `Cache-Control` 包含 `no-store`

### 9.4 支付与端到端（`tests/e2e`，API 级）
- 完整流程：创建 → 逐步保存 → 提交 → 结果为 preview → `/api/pay` → 结果变为 full
- 重复支付同一幂等键 → 200 且有效期不变；不同 session 复用幂等键 → 409；不存在的 session → 404
- 并发提交 → 只生成一条 assessment
- 保存与提交并发（`Promise.all` 同时发 PATCH 和 submit，多跑几轮）→ 要么 PATCH 先生效、被提交读到，要么 PATCH 返回 409；提交后 quiz_answers 不再变化，并且与 assessment 快照一致
- 同一用户两笔幂等键不同的支付并发 → 有效期正好延长 60 天
- 可选：Playwright 在浏览器里走一遍 funnel（时间允许再做）

### 9.5 README 中的覆盖说明
列出已覆盖的场景、选择理由，以及暂未覆盖的部分和原因（例如：真实支付签名校验、限流、英制单位、多语言、大规模压测）。另外写明 §6.4 的算法已知局限。

## 10. 部署与演示数据

- **第 1 天就部署**（P1），之后每次 push 自动更新线上版本，避免最后一天才处理部署问题。
- **Netlify 部署**（免费版）；Supabase Postgres。原计划用 Vercel，但注册卡在人工审核，改用 Netlify。仓库同时保留 `vercel.json`，两个平台都执行同一个构建脚本 `npm run deploy:build`，以后可以切换。
- **函数和数据库放在同一区域：美东俄亥俄（AWS us-east-2）。** Netlify 免费版的函数区域固定在俄亥俄，只有 Pro 及以上套餐才能改，所以数据库跟着函数走。Vercel 免费版的默认区域 iad1（华盛顿）离俄亥俄也很近，以后切换平台不用换库。
  - 曾经用过新加坡的数据库：函数到数据库每次往返约 0.2 秒，P3 一次保存要依次执行十几条 SQL，会接近事务超时，所以在还没有真实数据时换成了俄亥俄。
  - 大陆访问实测（itdog.cn）：大陆用户大多被解析到 Netlify 的新加坡边缘节点，能访问但比较慢。要明显改善只能把服务放到香港（`BUILD_STANDALONE=1` 已为此保留 standalone 构建），不在两天范围内，写进 README 的已知局限。
- Prisma 使用两个连接串：`DATABASE_URL`（运行时，Supabase transaction pooler，端口 6543，带 `pgbouncer=true`）和 `DIRECT_URL`（Prisma CLI 迁移用，Supabase session pooler，端口 5432；Supabase 直连地址默认仅 IPv6，部署平台的构建环境可能无法连接）。连接串只存在本地 `.env.*` 和 Netlify 后台的 Production 环境变量里。
- 构建时执行 `prisma generate` 与 `prisma migrate deploy`，再 `next build`。
- `prisma/seed.ts` 创建两个演示 session（固定 UUID，写进 README）：
  - 已提交、**已支付**的 session；
  - 已提交、**未支付**的 session。
  评审可以直接对比两者的 `GET /result`。
- README 提供 cURL：创建、保存、提交、查结果、支付、再查结果。

## 11. 刻意不做（2 天范围外）

登录注册、真实支付、签名校验、限流、英制单位后端支持、问题后台配置、多语言。README 中说明。
