# 健康测评数据库

一位用户可以有多次测评，每次测评最多生成一份评估。订阅归用户所有。当前匿名流程每次开始测评都会创建新用户，因此两份演示测评分别使用独立的用户。

图中采用 PostgreSQL 表名和列名。字段映射见 [Prisma 模型](../prisma/schema.prisma)，数据库类型和约束见[迁移 SQL](../prisma/migrations/20261220092126_init/migration.sql)。

```mermaid
erDiagram
    users ||--o{ quiz_sessions : "发起测评"
    quiz_sessions ||--o{ quiz_answers : "按题保存"
    quiz_sessions ||--o| assessments : "提交后生成"
    users ||--o| subscriptions : "持有当前订阅"
    users ||--o{ payments : "发起支付"
    quiz_sessions |o--o{ payments : "关联支付来源"
    subscriptions |o--o{ payments : "关联支付流水"

    users {
        uuid id PK
        timestamptz(6) created_at
    }

    quiz_sessions {
        uuid id PK "对外的 sessionId"
        uuid user_id FK
        session_status status
        integer current_step "最后答完的题号"
        integer max_client_seq "已收到的最大序号"
        timestamptz(6) created_at
        timestamptz(6) updated_at
        timestamptz(6) completed_at "可空"
    }

    quiz_answers {
        uuid id PK
        uuid session_id FK
        varchar(64) question_key "与 session_id 联合唯一"
        jsonb value
        integer client_seq "该题的保存序号"
        timestamptz(6) created_at
        timestamptz(6) updated_at
    }

    assessments {
        uuid id PK
        uuid session_id FK, UK
        varchar(16) algorithm_version
        varchar(16) sex
        smallint age
        decimal height_cm "decimal(4,1)"
        decimal weight_kg "decimal(4,1)"
        decimal target_weight_kg "decimal(4,1)"
        varchar(16) activity_level
        varchar(16) goal
        decimal bmi "decimal(4,1)"
        varchar(16) bmi_category
        integer bmr
        integer tdee
        integer daily_calories
        decimal weekly_rate_kg "decimal(3,2)"
        integer weeks_to_goal
        date target_date
        jsonb projection
        timestamptz(6) created_at "对外的 computedAt"
    }

    subscriptions {
        uuid id PK
        uuid user_id FK, UK
        subscription_status status
        varchar(32) plan
        timestamptz(6) current_period_start
        timestamptz(6) current_period_end
        timestamptz(6) created_at
        timestamptz(6) updated_at
    }

    payments {
        uuid id PK
        uuid user_id FK
        uuid session_id FK "可空"
        uuid subscription_id FK "可空"
        varchar(64) idempotency_key UK
        varchar(16) provider
        integer amount_cents
        char(3) currency
        payment_status status
        jsonb raw_payload
        timestamptz(6) created_at
    }
```

## 约束与写入行为

- **每次测评的每道题只保存一行答案**，由联合唯一索引 `quiz_answers(session_id, question_key)` 保证。更新时仅接受比该题 `client_seq` 更大的序号，会话进度由 `max_client_seq` 单独控制。
- **提交后保留快照**。`assessments.session_id` 唯一。评估保存七项核心输入、算法版本和结果。快照中的 `sex`、`activity_level`、`goal` 使用 `varchar(16)`，通过 `CHECK` 限制取值。
- **支付流水与订阅分开记录**。`payments.idempotency_key` 全局唯一。不同的支付流水可指向同一条订阅，`subscriptions.user_id` 唯一。每笔流水必须属于一位用户，关联的会话和订阅允许为空。
- **只有答案会随会话级联删除**。其余外键均使用 `ON DELETE RESTRICT`，例如已有评估或关联支付的会话不能直接删除。
