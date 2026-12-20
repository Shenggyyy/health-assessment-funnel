import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";
import { getDb } from "@/server/db";

// Direct inserts expose the PostgreSQL SQLSTATE and exact CHECK constraint name.
const connectionString = process.env.TEST_DATABASE_URL;
if (!connectionString || connectionString !== process.env.DATABASE_URL) {
  throw new Error("The database project must use TEST_DATABASE_URL");
}
const pool = new Pool({ connectionString, max: 1 });
const db = getDb();
afterAll(() => pool.end());

function createSession() {
  return db.quizSession.create({ data: { user: { create: {} } } });
}

const snapshot = {
  age: 28,
  heightCm: 165,
  weightKg: 68,
  targetWeightKg: 60,
  dailyCalories: 1450,
  sex: "female",
  activityLevel: "light",
  goal: "lose",
};

function insertAssessment(sessionId: string, overrides: Partial<typeof snapshot> = {}) {
  const row = { ...snapshot, ...overrides };
  return pool.query(
    `INSERT INTO assessments (
       session_id, age, height_cm, weight_kg, target_weight_kg, daily_calories,
       sex, activity_level, goal, algorithm_version, bmi, bmi_category, bmr,
       tdee, weekly_rate_kg, weeks_to_goal, target_date, projection
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, 'v1', 25.0, 'overweight', 1410,
       1939, 0.50, 16, DATE '2027-04-11', '[]'::jsonb
     )`,
    [
      sessionId,
      row.age,
      row.heightCm,
      row.weightKg,
      row.targetWeightKg,
      row.dailyCalories,
      row.sex,
      row.activityLevel,
      row.goal,
    ],
  );
}

describe("unique constraints and foreign keys", () => {
  it("scopes answer uniqueness to both session and question", async () => {
    const first = await createSession();
    const second = await createSession();
    const answer = { sessionId: first.id, questionKey: "age", value: 28, clientSeq: 1 };
    await db.quizAnswer.create({ data: answer });
    await db.quizAnswer.create({ data: { ...answer, sessionId: second.id } });
    await db.quizAnswer.create({ data: { ...answer, questionKey: "heightCm", value: 165 } });
    await expect(
      db.quizAnswer.create({ data: { ...answer, value: 29, clientSeq: 2 } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("cascades session deletion to answers and rejects orphan answers", async () => {
    const { id: sessionId } = await createSession();
    const data = { sessionId, questionKey: "age", value: 28, clientSeq: 1 };
    await db.quizAnswer.create({ data });
    await db.quizSession.delete({ where: { id: sessionId } });
    expect(await db.quizAnswer.count({ where: { sessionId } })).toBe(0);
    await expect(db.quizAnswer.create({ data })).rejects.toMatchObject({ code: "P2003" });
  });

  it("allows only one assessment per session", async () => {
    const { id } = await createSession();
    await insertAssessment(id);
    await expect(insertAssessment(id, { age: 29 })).rejects.toMatchObject({
      code: "23505",
      constraint: "assessments_session_id_key",
    });
  });

  it("allows only one subscription per user", async () => {
    const { userId } = await createSession();
    const data = {
      userId,
      status: "active" as const,
      plan: "monthly",
      currentPeriodStart: new Date("2026-12-20T00:00:00Z"),
      currentPeriodEnd: new Date("2027-01-19T00:00:00Z"),
    };
    await db.subscription.create({ data });
    await expect(
      db.subscription.create({ data: { ...data, status: "expired" } }),
    ).rejects.toMatchObject({
      code: "P2002",
    });
  });

  it("rejects reuse of a payment idempotency key even across users", async () => {
    const first = await createSession();
    const second = await createSession();
    const data = {
      idempotencyKey: randomUUID(),
      status: "succeeded" as const,
      amountCents: 0,
      currency: "USD",
      rawPayload: {},
    };
    await db.payment.create({ data: { ...data, userId: first.userId, sessionId: first.id } });
    await expect(
      db.payment.create({ data: { ...data, userId: second.userId, sessionId: second.id } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });
});

describe("PostgreSQL CHECK constraints", () => {
  it.each([
    ["age", { age: 17 }],
    ["age", { age: 81 }],
    ["height_cm", { heightCm: 119.9 }],
    ["height_cm", { heightCm: 230.1 }],
    ["weight_kg", { weightKg: 29.9 }],
    ["weight_kg", { weightKg: 300.1 }],
    ["target_weight_kg", { targetWeightKg: 29.9 }],
    ["target_weight_kg", { targetWeightKg: 300.1 }],
    ["daily_calories", { dailyCalories: 0 }],
    ["sex", { sex: "invalid" }],
    ["activity_level", { activityLevel: "invalid" }],
    ["goal", { goal: "invalid" }],
  ] as const)("rejects invalid %s: %j", async (column, value) => {
    const { id } = await createSession();
    await expect(insertAssessment(id, value)).rejects.toMatchObject({
      code: "23514",
      constraint: `assessments_${column}_check`,
    });
  });

  it.each([
    { age: 18, heightCm: 120, weightKg: 30, targetWeightKg: 30, dailyCalories: 1 },
    { age: 80, heightCm: 230, weightKg: 300, targetWeightKg: 300 },
  ])("accepts inclusive numeric limits at age $age", async (limits) => {
    const { id } = await createSession();
    const result = await insertAssessment(id, limits);
    expect(result.rowCount).toBe(1);
  });

  it.each([
    ["current_step", -1, 0],
    ["max_client_seq", 0, -1],
  ] as const)("rejects negative %s", async (column, step, seq) => {
    const { id } = await db.user.create({ data: {} });
    await expect(
      pool.query(
        "INSERT INTO quiz_sessions (user_id, current_step, max_client_seq) VALUES ($1, $2, $3)",
        [id, step, seq],
      ),
    ).rejects.toMatchObject({ code: "23514", constraint: `quiz_sessions_${column}_check` });
  });

  it("rejects answer sequence zero", async () => {
    const { id } = await createSession();
    await expect(
      pool.query(
        `INSERT INTO quiz_answers (session_id, question_key, value, client_seq)
         VALUES ($1, 'age', '28'::jsonb, 0)`,
        [id],
      ),
    ).rejects.toMatchObject({ code: "23514", constraint: "quiz_answers_client_seq_check" });
  });

  it("rejects a negative payment amount", async () => {
    const { userId } = await createSession();
    await expect(
      pool.query(
        `INSERT INTO payments (user_id, idempotency_key, amount_cents, currency, status, raw_payload)
         VALUES ($1, $2, -1, 'USD', 'failed', '{}'::jsonb)`,
        [userId, randomUUID()],
      ),
    ).rejects.toMatchObject({ code: "23514", constraint: "payments_amount_cents_check" });
  });
});
