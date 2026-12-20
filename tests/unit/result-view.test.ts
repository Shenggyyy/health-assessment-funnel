import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { computeAssessment } from "@/server/domain/assessment";
import { toFull, toPreview } from "@/server/domain/result-view";
import {
  fullResponseSchema,
  previewResponseSchema,
  type Subscription,
} from "@/shared/schemas/result";

const sessionId = "2eba9864-29fb-48be-96bb-7e43b97df7fa";
const assessment = {
  sessionId,
  ...computeAssessment(
    {
      sex: "female",
      goal: "lose",
      activityLevel: "light",
      age: 28,
      heightCm: 165,
      weightKg: 68.5,
      targetWeightKg: 60,
    },
    new Date("2026-12-20T08:00:00Z"),
  ),
};
const subscription: Subscription = {
  status: "active",
  currentPeriodEnd: new Date("2027-01-19T08:00:00Z"),
};
// 白名单及锁定字段独立于实际 schema，防止 schema 和视图同时新增字段时漏报。
const visible = {
  bmi: 25.2,
  bmiCategory: "overweight",
  goal: "lose",
  currentWeightKg: 68.5,
  targetWeightKg: 60,
};
const protectedKeys = [
  "targetDate",
  "weeksToGoal",
  "dailyCalories",
  "bmr",
  "tdee",
  "weeklyRateKg",
  "projection",
];

describe("toPreview", () => {
  it("returns exactly the public fields and names protected fields only in locked", () => {
    const preview = toPreview(assessment);
    expect(Object.keys(preview.assessment).sort()).toStrictEqual(Object.keys(visible).sort());
    expect(preview).toStrictEqual({
      access: "preview",
      sessionId,
      assessment: visible,
      locked: protectedKeys,
      paywall: {
        message: "解锁你的完整计划：目标日期、每日热量建议和体重预测曲线",
        payEndpoint: "/api/pay",
      },
    });
    const { locked, ...rest } = preview;
    const serialized = JSON.stringify(rest);
    for (const key of locked) expect(serialized).not.toContain(key);
    expect(serialized).not.toContain(assessment.targetDate);
  });

  it("does not expose new assessment fields by default", () => {
    const extended = { ...assessment, privateNotes: { details: "internal only" } };
    expect(toPreview(extended)).toStrictEqual(toPreview(assessment));
  });

  it("validates the response before returning it", () => {
    expect(() => toPreview({ ...assessment, sessionId: "bad-id" })).toThrow(ZodError);
  });

  it("rejects unexpected fields at every level and unknown locked names", () => {
    const preview = toPreview(assessment);
    for (const invalid of [
      { ...preview, subscription },
      { ...preview, assessment: { ...visible, bmr: assessment.bmr } },
      { ...preview, paywall: { ...preview.paywall, plan: "monthly" } },
      { ...preview, locked: [...protectedKeys.slice(1), "computedAt"] },
      { ...preview, locked: "targetDate" },
      { ...preview, assessment: { ...visible, bmi: 25.15 } },
    ]) {
      expect(previewResponseSchema.safeParse(invalid).success).toBe(false);
    }
  });
});

describe("toFull", () => {
  it("returns the plan, version and subscription without private input fields", () => {
    // §7.5 示例与算法测试中的手算相同。这里起点为 UTC 12 月 20 日，17 周后为 4 月 18 日。
    expect(toFull(assessment, subscription)).toStrictEqual({
      access: "full",
      sessionId,
      assessment: {
        ...visible,
        bmr: 1415,
        tdee: 1946,
        dailyCalories: 1450,
        weeklyRateKg: 0.5,
        weeksToGoal: 17,
        targetDate: "2027-04-18",
        projection: assessment.projection,
        algorithmVersion: "v1",
        computedAt: "2026-12-20T08:00:00.000Z",
      },
      subscription: { status: "active", currentPeriodEnd: "2027-01-19T08:00:00.000Z" },
    });
  });

  it("does not render a canceled subscription as active", () => {
    expect(() => toFull(assessment, { ...subscription, status: "canceled" })).toThrow(ZodError);
  });

  it("strictly checks the envelope, plan, projection points and subscription", () => {
    const full = toFull(assessment, subscription);
    const plan = full.assessment;
    for (const invalid of [
      { ...full, locked: protectedKeys },
      { ...full, assessment: { ...plan, sex: "female" } },
      { ...full, assessment: { ...plan, projection: [{ ...plan.projection[0], note: "extra" }] } },
      { ...full, subscription: { ...full.subscription, userId: "private" } },
      { ...full, assessment: { ...plan, weeklyRateKg: 0.455 } },
      { ...full, assessment: { ...plan, targetDate: "2027-02-29" } },
    ]) {
      expect(fullResponseSchema.safeParse(invalid).success).toBe(false);
    }
  });
});
