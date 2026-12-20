import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { computeAssessment, validateAssessmentInput } from "@/server/domain/assessment";
import type { CoreAnswers } from "@/shared/schemas/answers";

const now = new Date("2026-12-20T23:30:00-08:00");
const base: CoreAnswers = {
  sex: "female",
  age: 28,
  heightCm: 165,
  weightKg: 68.5,
  targetWeightKg: 60,
  goal: "lose",
  activityLevel: "light",
};

describe("computeAssessment", () => {
  it("matches the female example and is deterministic across the UTC date boundary", () => {
    // BMI = 68.5 / 1.65² ≈ 25.16 → 25.2。BMR = 685 + 1031.25 − 140 − 161 = 1415.25 → 1415。
    // TDEE = 1415 × 1.375 = 1945.625 → 1946。max(1200, 1946 − 500) = 1446 → 1450。
    // 每周 min(0.5, 0.685) = 0.5 kg，8.5 / 0.5 = 17 周。UTC 12 月 21 日加 119 天。
    const input = Object.freeze({ ...base });
    const result = computeAssessment(input, now);
    expect(result).toMatchObject({
      ...base,
      bmi: 25.2,
      bmiCategory: "overweight",
      bmr: 1415,
      tdee: 1946,
      dailyCalories: 1450,
      weeklyRateKg: 0.5,
      weeksToGoal: 17,
      targetDate: "2027-04-19",
      algorithmVersion: "v1",
      computedAt: "2026-12-21T07:30:00.000Z",
    });
    expect(now.toISOString()).toBe("2026-12-21T07:30:00.000Z");
    expect(computeAssessment(input, now)).toStrictEqual(result);
  });

  it("rounds male BMR before applying the active multiplier", () => {
    // BMI = 70 / 1.78² ≈ 22.09 → 22.1。BMR = 700 + 1112.5 − 150 + 5 = 1667.5 → 1668。
    // TDEE = 1668 × 1.725 = 2877.3 → 2877。2877 + 300 = 3177 → 3180。3.5 / 0.25 = 14 周。
    const input: CoreAnswers = {
      sex: "male",
      age: 30,
      heightCm: 178,
      weightKg: 70,
      targetWeightKg: 73.5,
      goal: "gain",
      activityLevel: "active",
    };
    expect(computeAssessment(input, now)).toMatchObject({
      bmi: 22.1,
      bmiCategory: "normal",
      bmr: 1668,
      tdee: 2877,
      dailyCalories: 3180,
      weeklyRateKg: 0.25,
      weeksToGoal: 14,
    });
  });

  it("uses the average offset for other and rounds TDEE at .5", () => {
    // BMI = 65.8 / 1.60² ≈ 25.70 → 25.7。BMR = 658 + 1000 − 150 − 78 = 1430。
    // TDEE = 1430 × 1.55 = 2216.5 → 2217。maintain 直接取 TDEE 再舍入到整十 → 2220。
    const input: CoreAnswers = {
      sex: "other",
      age: 30,
      heightCm: 160,
      weightKg: 65.8,
      targetWeightKg: 65.8,
      goal: "maintain",
      activityLevel: "moderate",
    };
    expect(computeAssessment(input, now)).toMatchObject({
      bmi: 25.7,
      bmiCategory: "overweight",
      bmr: 1430,
      tdee: 2217,
      dailyCalories: 2220,
    });
  });

  it("rounds calories ending in five up to the next ten", () => {
    // BMR = 670 + 1031.25 − 140 − 161 → 1400。1400 × 1.375 − 500 = 1425 → 1430。
    expect(computeAssessment({ ...base, weightKg: 67 }, now).dailyCalories).toBe(1430);
  });

  it("preserves tenths of a centimetre in both BMI and BMR", () => {
    // BMI = 68.5 / 1.652² ≈ 25.10。BMR = 685 + 1032.5 − 140 − 161 = 1416.5 → 1417。
    expect(computeAssessment({ ...base, heightCm: 165.2 }, now)).toMatchObject({
      bmi: 25.1,
      bmr: 1417,
    });
  });

  it.each<[CoreAnswers["sex"], number, number]>([
    // BMR = 455 + 937.5 − 400 + s → 832 / 998 / 915。各乘 1.2 取整后减 500，均触发下限。
    ["female", 998, 1200],
    ["male", 1198, 1500],
    ["other", 1098, 1350],
  ])("enforces the %s calorie floor for loss", (sex, tdee, dailyCalories) => {
    const input: CoreAnswers = {
      ...base,
      sex,
      age: 80,
      heightCm: 150,
      weightKg: 45.5,
      targetWeightKg: 43.2,
      activityLevel: "sedentary",
    };
    expect(computeAssessment(input, now)).toMatchObject({ tdee, dailyCalories });
  });

  it.each([
    // 先将 0.455 kg 舍入到 0.46 kg，再以 0.01 kg 为单位上取整。230 / 46 = 5。
    [45.5, 43.2, 0.46, 5],
    // 220 / 44 = 5，直接算 (44 − 41.8) / 0.44 会得到 5.000000000000006。
    [44, 41.8, 0.44, 5],
    [44, 41.7, 0.44, 6],
  ])(
    "uses the rounded rate for %s → %s kg",
    (weightKg, targetWeightKg, weeklyRateKg, weeksToGoal) => {
      const input = { ...base, heightCm: 150, weightKg, targetWeightKg };
      expect(computeAssessment(input, now)).toMatchObject({ weeklyRateKg, weeksToGoal });
    },
  );
});

describe("BMI and goal validation", () => {
  it.each<[number, number, number, string]>([
    // 1.65² × 18.44 ≈ 50.2，1.65² × 24.94 ≈ 67.9。身高 2 m 时 BMI 恰为 18.45、24.95 或 29.95。
    [165, 50.2, 18.4, "underweight"],
    [200, 73.8, 18.5, "normal"],
    [165, 67.9, 24.9, "normal"],
    [200, 99.8, 25, "overweight"],
    [200, 119.7, 29.9, "overweight"],
    [200, 119.8, 30, "obese"],
  ])("classifies %s cm, %s kg by displayed BMI", (heightCm, weightKg, bmi, bmiCategory) => {
    const targetWeightKg = heightCm === 165 ? 60 : 80;
    const goal = weightKg < targetWeightKg ? "gain" : "lose";
    const result = computeAssessment({ ...base, heightCm, weightKg, targetWeightKg, goal }, now);
    expect(result).toMatchObject({ bmi, bmiCategory });
  });

  it.each<[CoreAnswers["goal"], number, number, number]>([
    ["lose", 165, 60, 60.1],
    ["lose", 165, 60, 60],
    ["gain", 165, 60, 59.9],
    ["gain", 165, 60, 60],
    ["maintain", 165, 60, 57.9],
    ["maintain", 165, 60, 62.1],
    // 目标 BMI ≈ 18.44 → 18.4，所有方向都应拒绝。
    ["lose", 165, 60, 50.2],
    ["gain", 165, 50, 50.2],
    ["maintain", 165, 51, 50.2],
    ["gain", 200, 90, 100.2], // 25.05 → 25.1
    // 增重目标必须停在 normal 范围内（DESIGN §6.2：< 25）。
    ["gain", 200, 90, 99.8], // 24.95 → 25.0
    ["gain", 200, 90, 100], // 25.0
    ["gain", 200, 90, 100.1], // 25.025 → 25.0
  ])("rejects %s at %s cm, %s → %s kg", (goal, heightCm, weightKg, targetWeightKg) => {
    const input = { ...base, goal, heightCm, weightKg, targetWeightKg };
    const result = validateAssessmentInput(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues).toContainEqual(
      expect.objectContaining({ path: ["targetWeightKg"], message: expect.stringMatching(/\S/) }),
    );
    expect(() => computeAssessment(input, now)).toThrow(ZodError);
  });

  it.each<[CoreAnswers["goal"], number, number]>([
    ["lose", 80, 73.8], // 18.45 → 18.5
    ["maintain", 74, 73.8],
    ["gain", 70, 73.8],
    ["gain", 90, 99.7], // 24.925 → 24.9
  ])("accepts %s from %s to %s kg at the rounded BMI limits", (goal, weightKg, targetWeightKg) => {
    const input = { ...base, goal, heightCm: 200, weightKg, targetWeightKg };
    expect(validateAssessmentInput(input).success).toBe(true);
  });
});

describe("projection", () => {
  it.each([58, 60, 62])(
    "keeps only week zero for maintain with a %s kg target",
    (targetWeightKg) => {
      const result = computeAssessment(
        { ...base, goal: "maintain", weightKg: 60, targetWeightKg },
        now,
      );
      expect(result).toMatchObject({ weeklyRateKg: 0, weeksToGoal: 0, targetDate: "2026-12-21" });
      expect(result.projection).toStrictEqual([{ week: 0, date: "2026-12-21", weightKg: 60 }]);
    },
  );

  it("interpolates the absolute weight before rounding across a leap day", () => {
    // (68.5 + 67.8) / 2 = 68.15 → 68.2。减重差额先舍入会误得 68.1。
    const input = { ...base, targetWeightKg: 67.8 };
    const result = computeAssessment(input, new Date("2028-02-22T23:59:59.999Z"));
    expect(result.projection).toStrictEqual([
      { week: 0, date: "2028-02-22", weightKg: 68.5 },
      { week: 1, date: "2028-02-29", weightKg: 68.2 },
      { week: 2, date: "2028-03-07", weightKg: 67.8 },
    ]);
  });

  it.each<[CoreAnswers["goal"], number, number, number]>([
    // lose 以 0.5 kg/周、gain 以 0.25 kg/周上取整。13.2 / 0.25 = 52.8，需 53 周。
    ["lose", 60.1, 60, 1],
    ["gain", 60, 60.5, 2],
    ["lose", 86, 60, 52],
    ["gain", 50, 63.2, 53],
    ["lose", 300, 60, 480],
  ])("samples %s from %s to %s kg over %s weeks", (goal, weightKg, targetWeightKg, weeks) => {
    const result = computeAssessment({ ...base, goal, weightKg, targetWeightKg }, now);
    const { projection } = result;
    const intervals = Math.min(weeks, 52);
    expect(result.weeksToGoal).toBe(weeks);
    expect(projection).toHaveLength(intervals + 1);
    expect(projection[0]).toStrictEqual({ week: 0, date: "2026-12-21", weightKg });
    expect(projection.at(-1)).toStrictEqual({
      week: weeks,
      date: result.targetDate,
      weightKg: targetWeightKg,
    });
    for (const [i, point] of projection.entries()) {
      const { week, date } = point;
      expect(week).toBe(Math.round((i * weeks) / intervals));
      expect(date).toBe(new Date(Date.UTC(2026, 11, 21 + week * 7)).toISOString().slice(0, 10));
      const tenths = (weeks - week) * (weightKg * 10) + week * (targetWeightKg * 10);
      expect(point.weightKg).toBe(Math.round(tenths / weeks) / 10);
      if (i > 0) {
        const delta = point.weightKg - projection[i - 1].weightKg;
        expect(goal === "lose" ? -delta : delta).toBeGreaterThan(0);
      }
    }
  });
});
