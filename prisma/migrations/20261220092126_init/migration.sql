-- CreateEnum
CREATE TYPE "session_status" AS ENUM ('in_progress', 'completed');

-- CreateEnum
CREATE TYPE "subscription_status" AS ENUM ('active', 'canceled', 'expired');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('succeeded', 'failed');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_sessions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "status" "session_status" NOT NULL DEFAULT 'in_progress',
    "current_step" INTEGER NOT NULL DEFAULT 0,
    "max_client_seq" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMPTZ(6),

    CONSTRAINT "quiz_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quiz_answers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "question_key" VARCHAR(64) NOT NULL,
    "value" JSONB NOT NULL,
    "client_seq" INTEGER NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quiz_answers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assessments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "session_id" UUID NOT NULL,
    "algorithm_version" VARCHAR(16) NOT NULL,
    "sex" VARCHAR(16) NOT NULL,
    "age" SMALLINT NOT NULL,
    "height_cm" DECIMAL(4,1) NOT NULL,
    "weight_kg" DECIMAL(4,1) NOT NULL,
    "target_weight_kg" DECIMAL(4,1) NOT NULL,
    "activity_level" VARCHAR(16) NOT NULL,
    "goal" VARCHAR(16) NOT NULL,
    "bmi" DECIMAL(4,1) NOT NULL,
    "bmi_category" VARCHAR(16) NOT NULL,
    "bmr" INTEGER NOT NULL,
    "tdee" INTEGER NOT NULL,
    "daily_calories" INTEGER NOT NULL,
    "weekly_rate_kg" DECIMAL(3,2) NOT NULL,
    "weeks_to_goal" INTEGER NOT NULL,
    "target_date" DATE NOT NULL,
    "projection" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assessments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscriptions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "status" "subscription_status" NOT NULL,
    "plan" VARCHAR(32) NOT NULL,
    "current_period_start" TIMESTAMPTZ(6) NOT NULL,
    "current_period_end" TIMESTAMPTZ(6) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "session_id" UUID,
    "subscription_id" UUID,
    "idempotency_key" VARCHAR(64) NOT NULL,
    "provider" VARCHAR(16) NOT NULL DEFAULT 'mock',
    "amount_cents" INTEGER NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "payment_status" NOT NULL,
    "raw_payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "quiz_sessions_user_id_idx" ON "quiz_sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "quiz_answers_session_id_question_key_key" ON "quiz_answers"("session_id", "question_key");

-- CreateIndex
CREATE UNIQUE INDEX "assessments_session_id_key" ON "assessments"("session_id");

-- CreateIndex
CREATE UNIQUE INDEX "subscriptions_user_id_key" ON "subscriptions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "payments_idempotency_key_key" ON "payments"("idempotency_key");

-- AddForeignKey
ALTER TABLE "quiz_sessions" ADD CONSTRAINT "quiz_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quiz_answers" ADD CONSTRAINT "quiz_answers_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "quiz_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "quiz_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscriptions" ADD CONSTRAINT "subscriptions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "quiz_sessions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- DESIGN §5.2: enforce snapshot bounds even for direct SQL writes.
ALTER TABLE "assessments"
    ADD CONSTRAINT "assessments_age_check" CHECK ("age" BETWEEN 18 AND 80),
    ADD CONSTRAINT "assessments_height_cm_check" CHECK ("height_cm" BETWEEN 120 AND 230),
    ADD CONSTRAINT "assessments_weight_kg_check" CHECK ("weight_kg" BETWEEN 30 AND 300),
    ADD CONSTRAINT "assessments_target_weight_kg_check" CHECK ("target_weight_kg" BETWEEN 30 AND 300),
    ADD CONSTRAINT "assessments_daily_calories_check" CHECK ("daily_calories" > 0);

ALTER TABLE "quiz_sessions"
    ADD CONSTRAINT "quiz_sessions_current_step_check" CHECK ("current_step" >= 0),
    ADD CONSTRAINT "quiz_sessions_max_client_seq_check" CHECK ("max_client_seq" >= 0);

ALTER TABLE "quiz_answers"
    ADD CONSTRAINT "quiz_answers_client_seq_check" CHECK ("client_seq" >= 1);

ALTER TABLE "payments"
    ADD CONSTRAINT "payments_amount_cents_check" CHECK ("amount_cents" >= 0);

-- DESIGN §4: restrict snapshot choices without adding more PostgreSQL enum types.
ALTER TABLE "assessments"
    ADD CONSTRAINT "assessments_sex_check" CHECK ("sex" IN ('female', 'male', 'other')),
    ADD CONSTRAINT "assessments_activity_level_check" CHECK ("activity_level" IN ('sedentary', 'light', 'moderate', 'active')),
    ADD CONSTRAINT "assessments_goal_check" CHECK ("goal" IN ('lose', 'maintain', 'gain'));
