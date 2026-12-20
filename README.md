# 健康测评

[![CI](https://github.com/Shenggyyy/health-assessment-funnel/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Shenggyyy/health-assessment-funnel/actions/workflows/ci.yml)

[打开线上测评](https://health-assessment-funnel.netlify.app/) · [健康检查](https://health-assessment-funnel.netlify.app/api/health) · [API 文档](#api-文档) · [数据库关系图](docs/schema.md) · [Postman 集合](docs/postman_collection.json)

面向移动端的匿名健康测评。用户逐屏回答 8 个问题，刷新后可以继续上次进度。提交后先看到 BMI、分类和体重目标，模拟支付后可查看每日能量建议、达成时间和体重曲线。全程无需注册，模拟支付不会扣款。测评结果仅供参考，不构成医疗建议。

## 直接对比两份结果

点击下面的会话 ID 即可查看线上 JSON。两份测评都已提交，各自属于独立的匿名用户。请保留未支付示例供后续评审对比，试验支付可用下方脚本新建会话。

| 演示会话 | sessionId | 预期结果 |
|---|---|---|
| 已支付 | [`00000000-0000-4000-8000-000000000001`](https://health-assessment-funnel.netlify.app/api/sessions/00000000-0000-4000-8000-000000000001/result) | 会员有效期内 `full`，BMI 25.2，每日 1450 kcal，17 周 |
| 未支付 | [`00000000-0000-4000-8000-000000000002`](https://health-assessment-funnel.netlify.app/api/sessions/00000000-0000-4000-8000-000000000002/result) | `preview`，只显示公开字段和解锁说明 |

已支付示例为女性、28 岁、165 cm、轻度活动，从 68.5 kg 减至 60 kg。未支付示例为男性、32 岁、180 cm、中度活动，从 65 kg 增至 70 kg。生成后 30 天会员到期，届时可按[演示续期](#演示续期)重新模拟支付。

## 本地运行

项目使用 Node.js 24、Next.js 16 App Router、React 19、TypeScript strict 和 Zod 4。Prisma 7 通过 `@prisma/adapter-pg` 访问 PostgreSQL，测试使用 Vitest 和 Playwright。GitHub Actions 负责 CI，线上使用 Netlify 和 Supabase。

在仓库根目录使用 Node.js 24 最新维护版、npm 和 Docker Compose。先执行 `npm ci`，再用 `cp .env.example .env`（PowerShell 用 `Copy-Item .env.example .env`）生成本地配置。已有 `.env` 时核对下表，保留原文件。

```bash
docker compose up -d --wait postgres
npx prisma generate
npm run db:deploy
npm run db:seed
npm run dev
```

打开 [本机首页](http://localhost:3000/)，或请求 [本机健康检查](http://localhost:3000/api/health)。首次初始化卷时，Compose 创建 `health_dev`，并通过 [初始化 SQL](docker/init-test.sql) 创建 `health_test`，仅绑定本机 5433 端口。种子只用于演示，可跳过。生产模式使用 `npm run build`、`npm start`。

### 环境变量

| 变量 | 使用位置 | 配置说明 |
|---|---|---|
| `DATABASE_URL` | 应用运行时 | 本机 `health_dev`。生产用 Supabase transaction pooler，6543 端口，保留 `pgbouncer=true` |
| `DIRECT_URL` | Prisma CLI 迁移和种子 | 本机同为 `health_dev`。生产用 Supabase session pooler，5432 端口。种子只在子进程中让服务使用这一连接 |
| `TEST_DATABASE_URL` | Vitest 数据库测试、Playwright | 独立的 `health_test`。Vitest 会清空六张业务表，库名必须以 `_test` 结尾，切勿指向开发库或线上库 |
| `BUILD_STANDALONE` | 可选，仅构建时使用 | 自托管时设为 `1`，Netlify 和 Vercel 不设置 |

## 用 cURL 跑完整流程

下面的 Bash 脚本依赖 cURL 和 Node.js 24，默认请求线上地址，可以直接复制运行；在本机运行时把 `BASE` 改成 `http://localhost:3000`。脚本每次新建一个会话，不改动两个固定示例。每个请求打印一行 JSON：支付前的结果为 `preview`，支付后为 `full`。第 5 步调用题目要求的 `/pay`，再用同一个 `KEY` 重放一次，返回同一个 `paymentId`，会员期不会重复延长。

```bash
set -euo pipefail
BASE=https://health-assessment-funnel.netlify.app
JSON='Content-Type: application/json'

# 1. 创建
CREATED=$(curl -fsS -X POST "$BASE/api/sessions")
echo "$CREATED"
SID=$(node -p 'JSON.parse(process.argv[1]).sessionId' "$CREATED")
URL="$BASE/api/sessions/$SID"

# 2. 一次保存八题。网页端也可以逐题 PATCH
curl -fsS -X PATCH "$URL/answers" -H "$JSON" -d '{
  "clientSeq":1, "currentStep":8,
  "answers":{
    "sex":"female", "goal":"lose", "activityLevel":"light", "age":28,
    "heightCm":165, "weightKg":68.5, "targetWeightKg":60, "focusAreas":["belly"]
  }
}'
echo

# 3. 提交
curl -fsS -X POST "$URL/submit"
echo

# 4. 查预览
curl -fsS "$URL/result"
echo

# 5. 模拟支付：/pay 由 Next.js 转发到 /api/pay
KEY=$(node -p 'crypto.randomUUID()')
PAY="{\"sessionId\":\"$SID\",\"idempotencyKey\":\"$KEY\",\"plan\":\"monthly\"}"
curl -fsS "$BASE/pay" -H "$JSON" -d "$PAY"
echo
# 用同一个 KEY 重放：返回同一个 paymentId 和到期时间
curl -fsS "$BASE/pay" -H "$JSON" -d "$PAY"
echo

# 6. 查询完整结果
curl -fsS "$URL/result"
echo
```

**Postman** 可导入 [docs/postman_collection.json](docs/postman_collection.json)。集合变量 `baseUrl` 默认是线上地址。只对比演示数据时运行「只读演示」。「完整流程」可以直接对线上运行，也可以把 `baseUrl` 改为 `http://localhost:3000` 后在本机运行，按顺序执行整个文件夹。脚本会记录新建的会话，并用 `/pay` 重放 `/api/pay` 的同一笔请求，验证支付 ID 和到期时间保持不变。

## API 文档

用创建接口返回的 UUID 替换路径中的 `{sessionId}`。匿名模式下，持有该 ID 的人可以读取这份测评，请勿公开个人会话 ID。以下使用虚构 ID，示例目标为从 68.5 kg 减到 68 kg，便于展示完整的一周曲线。

- 有请求体时设 `Content-Type: application/json`，可带 `charset=utf-8`。请求体上限为 16,384 字节，拒绝未知字段。数值使用 JSON 数字。
- GET 无请求体。响应均为 JSON，带 `Cache-Control: no-store`。日期和时间按 UTC 表示。

### 创建会话 · `POST /api/sessions`

请求体留空或发送 `{}`。每次调用新建一个匿名用户和一个会话，成功返回 `201`。

```json
{
  "sessionId": "4837fa7d-c35e-4a1b-aef3-7b0bdf1272ac",
  "status": "in_progress", "currentStep": 0, "maxClientSeq": 0, "answers": {}
}
```

### 恢复进度 · `GET /api/sessions/{sessionId}`

成功返回 `200`。本例已答完第 5 题，从第 6 题继续。第 8 题保存后进入提交确认。已提交时 `status` 为 `completed`，`completedAt` 为提交时间，可直接查结果。

```json
{
  "sessionId": "4837fa7d-c35e-4a1b-aef3-7b0bdf1272ac",
  "status": "in_progress", "currentStep": 5, "maxClientSeq": 5,
  "answers": {"sex": "female", "goal": "lose", "activityLevel": "light", "age": 28, "heightCm": 165},
  "completedAt": null
}
```

### 保存答案 · `PATCH /api/sessions/{sessionId}/answers`

每次发送 1–8 道题。`clientSeq` 为 1–2147483647 的整数，恢复后从 `maxClientSeq + 1` 继续。同一次保存重试沿用原序号，新编辑递增序号。`currentStep` 可选，取 0–8 的整数，省略时保留原进度。

| 题号 | `answers` 字段 | 取值 |
|---|---|---|
| 1 | `sex` | `female`、`male`、`other` |
| 2 | `goal` | `lose`、`maintain`、`gain` |
| 3 | `activityLevel` | `sedentary`、`light`、`moderate`、`active` |
| 4 | `age` | 18–80 岁，整数 |
| 5 | `heightCm` | 120–230 cm，最多 1 位小数 |
| 6、7 | `weightKg`、`targetWeightKg` | 各 30–300 kg，最多 1 位小数 |
| 8 | `focusAreas` | 数组，选 1–5 个不重复的 `belly`、`arms`、`legs`、`back`、`glutes`，或单选 `["none"]` |

例如，一次保存最后三题。

```json
{
  "clientSeq": 6, "currentStep": 8,
  "answers": {"weightKg": 68.5, "targetWeightKg": 68, "focusAreas": ["belly"]}
}
```

成功返回 `200`。服务端逐题比较序号，新插入或更新的题目在 `applied` 中，重复或更旧的答案在 `ignored` 中。只有序号超过会话的 `maxClientSeq` 时才更新会话进度。

```json
{
  "applied": ["weightKg", "targetWeightKg", "focusAreas"], "ignored": [],
  "session": {
    "sessionId": "4837fa7d-c35e-4a1b-aef3-7b0bdf1272ac",
    "status": "in_progress", "currentStep": 8, "maxClientSeq": 6,
    "answers": {
      "sex": "female", "goal": "lose", "activityLevel": "light", "age": 28,
      "heightCm": 165, "weightKg": 68.5, "targetWeightKg": 68, "focusAreas": ["belly"]
    },
    "completedAt": null
  }
}
```

### 提交测评 · `POST /api/sessions/{sessionId}/submit`

请求体留空或发送 `{}`。先确认前 7 题齐全，再校验目标。减重应低于当前体重，增重应高于当前体重且目标 BMI 低于 25，维持体重允许相差最多 2 kg。所有目标 BMI 均须达到 18.5，按保留 1 位小数的值判断。

首次成功返回 `201`，重复提交返回 `200`，沿用原评估。响应与当时查询结果相同。以下为无有效订阅时的响应，`assessment` 仅含五个公开字段，`locked` 只列出受保护字段的名称。

```json
{
  "access": "preview",
  "sessionId": "4837fa7d-c35e-4a1b-aef3-7b0bdf1272ac",
  "assessment": {
    "bmi": 25.2, "bmiCategory": "overweight", "goal": "lose",
    "currentWeightKg": 68.5, "targetWeightKg": 68
  },
  "locked": ["targetDate", "weeksToGoal", "dailyCalories", "bmr", "tdee", "weeklyRateKg", "projection"],
  "paywall": {
    "message": "解锁你的完整计划：目标日期、每日热量建议和体重预测曲线",
    "payEndpoint": "/api/pay"
  }
}
```

### 模拟支付 · `POST /api/pay` 或 `POST /pay`

`/pay` 通过 Next.js 重写到 `/api/pay`。可先支付再提交。`plan` 可省略，仅支持 `monthly`（9.99 美元，30 天）。模拟回调不实际扣款，未校验支付平台签名。`idempotencyKey` 由 8–64 个英文字母、数字、下划线或连字符组成。

```json
{
  "sessionId": "4837fa7d-c35e-4a1b-aef3-7b0bdf1272ac",
  "idempotencyKey": "readme-4837fa7d-01", "plan": "monthly"
}
```

成功返回 `200`。同一会话以同一键重试时返回原 `paymentId` 和当前订阅状态，不重复续期。换新键会新增一笔支付，从当前时间与原到期时间中较晚的时刻起延长 30 天。

```json
{
  "paymentId": "06080256-6c91-4642-810d-b3a41a78a095",
  "status": "succeeded",
  "subscription": {"status": "active", "currentPeriodEnd": "2027-01-19T08:05:00.000Z"}
}
```

### 查询结果 · `GET /api/sessions/{sessionId}/result`

成功返回 `200`。每次查询按该用户的当前订阅判断权限。仅当 `status` 为 `active` 且 `currentPeriodEnd` 晚于请求时间时返回以下 `full`，否则返回上面的 `preview`。`projection` 最多 53 个点，维持体重时仅含第 0 周。

```json
{
  "access": "full",
  "sessionId": "4837fa7d-c35e-4a1b-aef3-7b0bdf1272ac",
  "assessment": {
    "bmi": 25.2, "bmiCategory": "overweight", "goal": "lose",
    "currentWeightKg": 68.5, "targetWeightKg": 68,
    "bmr": 1415, "tdee": 1946, "dailyCalories": 1450, "weeklyRateKg": 0.5,
    "weeksToGoal": 1, "targetDate": "2026-12-27",
    "projection": [
      {"week": 0, "date": "2026-12-20", "weightKg": 68.5},
      {"week": 1, "date": "2026-12-27", "weightKg": 68}
    ],
    "algorithmVersion": "v1", "computedAt": "2026-12-20T08:00:00.000Z"
  },
  "subscription": {"status": "active", "currentPeriodEnd": "2027-01-19T08:05:00.000Z"}
}
```

### 健康检查 · `GET /api/health`

数据库可用时返回 `200` 和 `{"status":"ok","db":"ok"}`，数据库探测失败时返回 `503` 和 `{"status":"error","db":"error"}`。

### 错误码

会话和支付接口返回 `error.code`、`error.message`，有字段问题时还会给出 `details`。例如，提交时仅缺当前体重会收到 `422`。

```json
{
  "error": {
    "code": "INCOMPLETE_ANSWERS", "message": "请先完成所有必答题",
    "details": [{"path": "answers.weightKg", "issue": "缺少必答题"}]
  }
}
```

| HTTP | `error.code` | 触发条件 |
|---|---|---|
| 400 | `INVALID_JSON` | JSON 语法或 UTF-8 编码错误 |
| 400 | `INVALID_SESSION_ID` | 路径中的 `sessionId` 不是合法 UUID |
| 404 | `SESSION_NOT_FOUND` | 找不到该会话 |
| 409 | `SESSION_COMPLETED` | 尝试修改已提交的答案 |
| 409 | `ASSESSMENT_NOT_READY` | 提交前查询结果 |
| 409 | `IDEMPOTENCY_KEY_REUSED` | 用同一支付幂等键支付另一个会话 |
| 413 | `PAYLOAD_TOO_LARGE` | 请求体超过 16 KB |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 需要 JSON 时缺少 `Content-Type` 或媒体类型不匹配 |
| 422 | `VALIDATION_ERROR` | 请求字段非法、存在未知字段、支付请求体中的 UUID 非法或目标校验失败 |
| 422 | `INCOMPLETE_ANSWERS` | 提交时缺少必答题，`details` 逐项列出 |
| 500 | `INTERNAL_ERROR` | 服务端处理异常，响应不包含内部细节 |

## 测试与覆盖范围

本地数据库运行、依赖和 Prisma Client 准备好后，执行 `npm test` 即可运行全部 Vitest 测试，包括纯单元、PostgreSQL 集成和 API 端到端测试。测试会对独立测试库执行迁移和清表。也可按需运行以下命令。

| 命令 | 覆盖内容和原因 |
|---|---|
| `npm run test:unit` | 数值边界、十进制取整、UTC 日期、已知算法值、目标方向、订阅边界、结果白名单及客户端响应校验。重点防止临界值误判和预览泄露 |
| `npm run test:integration` | 在 Vitest 进程中直接调用路由函数，使用真实 PostgreSQL 验证请求错误、进度恢复、同题乱序、不同题并发、保存与提交竞争、重复提交、支付重放和并发续期。另验证种子重跑、到期边界和固定 ID 冲突 |
| `npm run test:ui`（浏览器） | Playwright 用 Chromium 手机视口验证完整作答、刷新、响应丢失与重试、模拟支付、权限回退和重新测评，覆盖页面交互 |
| `npm run test:ui`（HTTP） | Playwright 通过真实 Next.js 服务分批保存八题、恢复进度、提交、查预览、调用 `POST /pay` 并查完整结果。检查预览原文无泄露、目标日期、跨路径支付幂等性、重写后的 JSON 错误及缓存头，以及 `GET /pay` 的方法限制 |
| `npm run lint`、`npm run typecheck`、`npm run build` | 检查分层、类型与生产构建。类型检查先运行 `next typegen`，干净检出也能生成图片和路由声明 |

浏览器测试首次运行前执行 `npx playwright install --only-shell chromium`，保留本机 34168 端口可用。与开发服务、数据库测试分开运行，避免共享构建目录或测试库冲突。

[CI 工作流](.github/workflows/ci.yml) 在 push 和 pull request 时启动 PostgreSQL 16，依次安装锁定依赖、生成 Prisma Client、部署迁移、执行 lint、typecheck 和 `npm test`。随后安装 Chromium 无头浏览器及系统依赖，运行 `npm run test:ui` 中的浏览器和 HTTP 测试。两套测试顺序使用同一个 `health_test` 库。仅当 Playwright 步骤失败时上传 HTML 报告和可用的页面截图。生产构建单独运行。

**尚未覆盖的场景**包括真实支付及签名、注册登录、限流、英制单位和多语言，这些功能超出演示范围。并发测试侧重验证写入顺序和一致性，未做生产规模压测。浏览器测试使用 Chromium，未覆盖 iOS Safari 真机、实际跨境网络波动和长时间后台挂起。

## 设计取舍与已知局限

详见 [DESIGN.md 第 5.3 节](docs/DESIGN.md#53-关键设计取舍) 和[六张表的 ER 图](docs/schema.md)。

- **答案按题分行**。`(session_id, question_key)` 唯一，`jsonb` 支持不同题型，新增问题无需改表。分行避免不同题目的更新互相覆盖，代价是应用层要用问题目录和 Zod 约束每个值的类型。
- **提交时保留输入快照**。PATCH 和提交锁定同一会话行，评估用强类型列保存七项核心输入、结果和算法版本。`assessments.session_id` 唯一，算法升级后旧结果仍可解释、复算。
- **订阅属于用户**。同一用户未来可拥有多份测评。当前匿名模式每次创建会话都会创建新用户，重新测评无法继承原会员权益。用户确认重新测评后，本机会清除原会话 ID，数据库仍保留旧结果。
- **支付与订阅分表**。流水保留每一笔支付和全局唯一幂等键。订阅保存当前权益，两个不同键的并发支付通过原子更新累计 60 天。
- **预览由白名单构造**。只返回 BMI、分类、目标方向和两项体重。预测时间、每周速度和曲线一起隐藏，避免通过有限字段反推完整预测。页面中的模糊曲线来自固定占位图。
- **算法边界**。见 [DESIGN.md 第 6.4 节](docs/DESIGN.md#64-已知局限v1-保留readme-中说明)。减重时每日建议摄入受安全下限约束，实际热量缺口可能小于 500 kcal，甚至没有缺口，预测周数仍按设定速度计算。周数向上取整，显示的每周速度是上限，平均速度可能更低。
- **恢复边界**。本地仅持久化 `sessionId`。草稿、待保存队列与本次支付的重试键保留在当前页面内存中。强制刷新只能找回服务端已保存的进度。创建会话本身没有幂等键，响应丢失后重试可能留下空会话。

## 部署与演示维护

本项目使用 Netlify 免费版，函数固定在美国俄亥俄 `us-east-2`，Supabase PostgreSQL 也放在同一区域，以减少一次保存事务中多条 SQL 的跨区往返。根据 [P1 部署与访问实测](docs/reports/P1.md)，中国大陆大部分监测点解析到新加坡边缘节点，能够访问但较慢。后续可在香港自托管，构建时启用 `BUILD_STANDALONE=1`，再用 `node .next/standalone/server.js` 启动。

Netlify 跟踪 `main`，在 Production 配置 `DATABASE_URL`、`DIRECT_URL`。仓库保留 `vercel.json`。两个平台的 `npm run deploy:build` 均按 `prisma generate`、`prisma migrate deploy`、`next build` 的顺序执行，部署不会自动灌入演示数据。

### 写入线上种子

在本机生成 Prisma Client 后，临时提供目标库的 **`DIRECT_URL`**，再运行 `npm run db:seed`。下列写法交互式读取连接串，不将其写入项目文件或命令历史。只在获授权的数据库执行，运行前核对目标。无需在生产环境运行测试或重置数据库。

**Windows PowerShell**

```powershell
$previous = $env:DIRECT_URL
try {
    $secret = Read-Host '请输入线上 DIRECT_URL' -AsSecureString
    $env:DIRECT_URL = [System.Net.NetworkCredential]::new('', $secret).Password
    if ([string]::IsNullOrWhiteSpace($env:DIRECT_URL)) { throw '连接串不能为空' }
    npm run db:seed
    if ($LASTEXITCODE -ne 0) { throw '种子执行失败' }
} finally {
    $env:DIRECT_URL = $previous
    if ($secret) { $secret.Dispose() }
}
```

**Bash**

```bash
(
  read -r -s -p '请输入线上 DIRECT_URL: ' DIRECT_URL || exit 1
  echo
  test -n "$DIRECT_URL" || exit 1
  export DIRECT_URL
  npm run db:seed
)
```

如果维护者已有受保护的 `.env.supabase`，可在没有预设 `DIRECT_URL` 的独立终端通过 `DOTENV_CONFIG_PATH=.env.supabase` 临时加载，无需打开或复制文件内容。Bash 使用 `DOTENV_CONFIG_PATH=.env.supabase npm run db:seed`。PowerShell 使用 `$env:DOTENV_CONFIG_PATH = '.env.supabase'` 后运行 `npm run db:seed`，结束后关闭该终端。勿将任何线上连接串提交到仓库。

[种子脚本](prisma/seed.ts) 使用固定会话 ID、独立的用户和固定支付幂等键。重复执行沿用已提交的评估和原支付记录，既不延长已支付会员期，也不撤销别人后来对示例做的支付。遇到会话归属或答案冲突会停止。

### 演示续期

已支付示例的 30 天从首次种子支付时起算。到期后重新运行种子仍会得到 `preview`。需要续期时，维护者可运行下方 Bash 命令，为已支付示例生成一笔具有新幂等键的模拟支付。若响应丢失，沿用这次的 `KEY` 重试 cURL。每换一次新键都会再延长 30 天。

```bash
BASE=https://health-assessment-funnel.netlify.app
SID=00000000-0000-4000-8000-000000000001
KEY=$(node -p 'crypto.randomUUID()')
curl -fsS "$BASE/api/pay" -H 'Content-Type: application/json' \
  -d "{\"sessionId\":\"$SID\",\"idempotencyKey\":\"$KEY\",\"plan\":\"monthly\"}"
echo
curl -fsS "$BASE/api/sessions/$SID/result"
echo
```

## AI 协作分工

袁升负责所有决策、平台登录与授权。Codex 的共同作者行从 P4 开始，之前的提交只列出 Claude 的共同作者行。实际分工以表中记录为准。

| 阶段 | 编写或执行 | 验收与修正 | 提交 |
|---|---|---|---|
| 设计文档、AGENTS.md、提示词 | 袁升、Claude Code | 袁升决策 | — |
| P0 工程与数据库基础 | Codex | Claude Code 验收并修正健康检查 | `4f9ba6d` |
| P1 Netlify 配置 | Claude Code（分工调整前） | Claude Code | `b0df8df` |
| P1 部署、迁库 | Codex 操作 | Claude Code 撰写部署文档与验收记录 | `b5c97cc`（文档） |
| P2 领域计算与校验 | Codex | Claude Code | `9fb869c` |
| P3 会话与增量保存 | Codex | Claude Code | `cd98b6a` |
| P4 提交、结果与模拟支付 | Codex | Claude Code | `fbeb839` |
| P5 移动端测评流程 | Codex | Claude Code | `56f6a82` |
| CI 修复：类型检查前生成 Next.js 类型 | Claude Code | 袁升确认提交 | `aa96ea6` |
| P6 演示种子与文档 | Codex（线上清理经袁升确认） | Claude Code，并修正页脚被 Netlify 徽标遮挡 | `c22e354` |
| P6.5 `/pay` 的 HTTP 测试、浏览器测试接入 CI | Codex | Claude Code（含变异测试）；同时按实现更新 DESIGN §5.1 | `d37b55a` |
| P7 交付前核对、README 修订、交付文档 | Claude Code | 袁升 | — |

## AI 复盘

### 分工方式

我用了两个 AI，并给它们不同的角色：

- **Claude Code 做技术负责人和审查者**：和我一起写设计文档（[DESIGN.md](docs/DESIGN.md)）、给 Codex 的规则（[AGENTS.md](AGENTS.md)）和每个阶段的提示词；Codex 交付后，它亲自跑 lint、类型检查和测试，读 diff，对照设计逐条验收，并对高风险阶段做对抗测试。
- **Codex 做主力开发**：按阶段实现代码和测试，每个阶段写一份报告（[docs/reports/](docs/reports/)）。设计有问题时先在报告里提出，不擅自偏离。
- **我负责决策**：所有设计变更、平台登录与授权、线上数据的删除，都由我确认后才执行。两个 AI 之间不直接通信，由我转发。

这样做的目的是不把 AI 当成「代码生成器」，而是让一个 AI 写、另一个 AI 带着设计去审，我来拍板。每次修正或否决都记进 [docs/AI_LOG.md](docs/AI_LOG.md)，下面的例子都来自这份日志。

从 P0 开工（12 月 20 日 17:13）到 P6.5 验收结束（21:33），实现加验收共约 4 小时 20 分钟，部分阶段在两个 Codex 对话里并行（各阶段用时见 [AI_LOG](docs/AI_LOG.md#阶段用时)）。

### 各环节怎么用 AI

- **数据库建模**：先让 AI 观察竞品 BetterMe 的数据流（哪一步产生什么数据、哪些需要持久化、付费前后能看到什么），再一起定下 6 张表：答案按题分行、提交时保存输入快照、订阅挂在用户上、支付流水和订阅分表、幂等键全局唯一。Codex 写迁移时把性别、目标、活动水平从原生 enum 改成了 varchar 加 CHECK，并说明理由（以后增删取值只需改约束）；审查后我接受了这个偏离，并同步更新了设计文档。
- **Mock 数据**：种子脚本复用真实的提交和支付服务，保证演示数据和真实流程一致。两个演示 session 属于不同用户，否则未支付的那份也会被会员权益覆盖。AI 提前提醒了一个坑：Zod 只接受合法的 v4 UUID，「全 0 加 1」这种写法会被拒绝。清理线上测试数据时，先只读统计行数，等我明确确认后，才在一个事务里执行。
- **复杂逻辑**：
  - 健康算法：Mifflin-St Jeor 公式、整数舍入、UTC 日期；
  - 分步保存的并发：锁住会话行，每道题按客户端序号只接受更新的值；
  - 支付幂等：幂等键唯一约束，加上一次原子的续期更新；
  - 非会员结果：按白名单构造，而不是从完整结果里删字段。
- **测试与边界**：现在共有 323 个 Vitest 测试和 10 个 Playwright 测试，都在 CI 里跑。除了让 Codex 生成边界用例，审查时还做了几件「不信报告」的事：
  - 用真实服务构造乱序、重复和 30 路并发保存；
  - 8 路同键并发支付；
  - 对算法做 57,361 组输入的全量扫描；
  - 交付前把 `/pay` 的转发故意改坏，确认 8 个新测试全部失败，证明测试不是摆设。

### 否决或修正 AI 方案的例子

1. **否决竞品调研里的一个结论。** Codex 的调研总结写着「预测周期随测评结果变化（本次 6 周，原记录 7 周）」。我没有据此改设计：两次实测的输入不同，第二次也没记录输入，两个样本推不出规律；调研正文自己也写了「无法由两例推导固定周期」，是总结说得比正文更满。
2. **修改防泄露测试的方案。** Codex 指出，响应里的 `locked` 数组（列出被锁字段的名字）会让「整个响应不含受保护键名」的断言误判，建议改成递归检查对象键、放行 `locked` 里的字符串。我采纳了这个问题，但换了更简单的做法：测试先剥掉 `locked`，再对整串做断言，同时断言字段集合严格等于白名单。递归放行写起来复杂，本身就容易出错。
3. **不采纳「让后端多返回一个标志」。** 低热量提示的判断条件没考虑热量四舍五入到整十，默认示例也会误报。这个错误出在设计文档里，是 Codex 实现时发现的。它建议后端多返回一个「是否触发热量下限」的标志，我没采纳：这要改接口；只把前端条件改成 `dailyCalories − (tdee − 500) > 5` 就能解决。
4. **增重上限的边界。** 设计写的是「增重目标 BMI ≤ 25」，Codex 指出 25.0 已经属于超重。我把设计改成 `< 25`，并补了 24.95 和 24.925 两个边界测试。

### AI 也会出错，所以要有兜底

- Codex 和 Claude Code 在本地都报告类型检查通过，但 CI 失败了：本地有开发服务器生成的类型文件，而 CI 是干净检出。修复后，验收改为先删除生成文件再检查。
- Codex 最初写的健康检查在数据库故障时仍返回 200，会把故障藏起来，验收时改成了 503。

这些问题都靠 CI、对抗测试和逐条验收发现，而不是靠 AI 的自我报告。

### 提交记录的说明

从 P4 起，commit 才同时带 Claude 和 Codex 的共同作者行；P0 到 P3 的 commit 里没有 Codex 那一行。为了不改写已推送的历史，真实分工以 上面的「AI 协作分工」表为准。
