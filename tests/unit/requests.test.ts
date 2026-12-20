import { describe, expect, it } from "vitest";
import { patchAnswersSchema, paySchema } from "@/shared/schemas/requests";

describe("PATCH answers", () => {
  const patch = { clientSeq: 1, answers: { weightKg: 68.3 } };
  const allAnswers = {
    sex: "other",
    goal: "gain",
    activityLevel: "active",
    age: 80,
    heightCm: 180.2,
    weightKg: 70.1,
    targetWeightKg: 73.7,
    focusAreas: ["arms", "legs"],
  };

  it("accepts a single answer without currentStep, or all eight answers", () => {
    expect(patchAnswersSchema.parse(patch)).toStrictEqual(patch);
    const full = { clientSeq: 2_147_483_647, currentStep: 8, answers: allAnswers };
    expect(patchAnswersSchema.parse(full)).toStrictEqual(full);
  });

  it.each([
    ["clientSeq", -1, false],
    ["clientSeq", 0, false],
    ["clientSeq", 1, true],
    ["clientSeq", 1.5, false],
    ["clientSeq", 2_147_483_647, true],
    ["clientSeq", 2_147_483_648, false],
    ["clientSeq", "1", false],
    ["clientSeq", null, false],
    ["currentStep", -1, false],
    ["currentStep", 0, true],
    ["currentStep", 7.5, false],
    ["currentStep", 8, true],
    ["currentStep", 9, false],
    ["currentStep", "6", false],
    ["currentStep", null, false],
  ])("checks %s = %j (accepted: %s)", (key, value, accepted) => {
    expect(patchAnswersSchema.safeParse({ ...patch, [key]: value }).success).toBe(accepted);
  });

  it.each([
    { answers: { age: 28 } },
    { clientSeq: 1 },
    { ...patch, unknown: true },
    { ...patch, answers: {} },
    { ...patch, answers: null },
    { ...patch, answers: [] },
    { ...patch, answers: { ...allAnswers, ninth: 9 } },
    { ...patch, answers: { age: "28" } },
    { ...patch, answers: { age: 28, weightKg: 68.55 } },
    { ...patch, answers: { age: 28, targetWeightKg: undefined } },
    { ...patch, answers: { focusAreas: ["none", "legs"] } },
  ])("rejects invalid request %#", (body) => {
    expect(patchAnswersSchema.safeParse(body).success).toBe(false);
  });

  it.each(["__proto__", "constructor", "toString", "unknown"])(
    "rejects %s as an unknown own key even beside a valid answer",
    (key) => {
      const body: unknown = JSON.parse(`{"clientSeq":1,"answers":{"age":28,"${key}":{}}}`);
      const result = patchAnswersSchema.safeParse(body);
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues).toMatchObject([
          { code: "unrecognized_keys", path: ["answers"], keys: [key] },
        ]);
      }
    },
  );

  it("reports the invalid answer path for JSON numeric overflow", () => {
    const body: unknown = JSON.parse('{"clientSeq":1,"answers":{"weightKg":1e309}}');
    const result = patchAnswersSchema.safeParse(body);
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues).toMatchObject([{ path: ["answers", "weightKg"] }]);
    }
  });
});

describe("pay", () => {
  const pay = { sessionId: "3d45c462-0893-47a8-a2a4-6bc677208076", idempotencyKey: "Aa0_b-Z9" };

  it("defaults to monthly and accepts both key length limits", () => {
    expect(paySchema.parse(pay)).toStrictEqual({ ...pay, plan: "monthly" });
    const explicit = { ...pay, idempotencyKey: "a".repeat(64), plan: "monthly" };
    expect(paySchema.parse(explicit)).toStrictEqual(explicit);
  });

  it.each([
    { sessionId: pay.sessionId },
    { idempotencyKey: pay.idempotencyKey },
    { ...pay, sessionId: "not-a-uuid" },
    { ...pay, idempotencyKey: "1234567" },
    { ...pay, idempotencyKey: "a".repeat(65) },
    { ...pay, idempotencyKey: "bad key!" },
    { ...pay, idempotencyKey: 12345678 },
    { ...pay, plan: "annual" },
    { ...pay, plan: null },
    { ...pay, amountCents: 999 },
  ])("rejects invalid request %#", (body) => {
    expect(paySchema.safeParse(body).success).toBe(false);
  });
});
