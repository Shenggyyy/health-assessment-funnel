import { describe, expect, it } from "vitest";
import { questions, validateAnswer, validateCoreAnswers } from "@/server/domain/questions";
import { questionKeySchema, toTenths, type CoreAnswers } from "@/shared/schemas/answers";

const core: CoreAnswers = {
  sex: "female",
  goal: "lose",
  activityLevel: "light",
  age: 28,
  heightCm: 165,
  weightKg: 68.5,
  targetWeightKg: 60,
};

it("lists each question once, in step order, with its own answer schema", () => {
  expect(questions.map(({ key, step, kind, type }) => [key, step, kind, type])).toStrictEqual([
    ["sex", 1, "core", "single"],
    ["goal", 2, "core", "single"],
    ["activityLevel", 3, "core", "single"],
    ["age", 4, "core", "number"],
    ["heightCm", 5, "core", "number"],
    ["weightKg", 6, "core", "number"],
    ["targetWeightKg", 7, "core", "number"],
    ["focusAreas", 8, "extra", "multiple"],
  ]);
  expect(questions.map(({ key }) => key)).toStrictEqual(questionKeySchema.options);
  const answers = { ...core, focusAreas: ["none"] };
  for (const { key, schema } of questions) {
    expect(schema.parse(answers[key])).toStrictEqual(answers[key]);
    expect(validateAnswer(key, answers[key])).toStrictEqual({ success: true, data: answers[key] });
  }
});

describe("validateAnswer", () => {
  it.each([
    ["age", 17, false],
    ["age", 18, true],
    ["age", 28, true],
    ["age", JSON.parse("28.0"), true],
    ["age", 28.5, false],
    ["age", 80, true],
    ["age", 81, false],
    ["heightCm", 119.9, false],
    ["heightCm", 120, true],
    ["heightCm", 168.3, true],
    ["heightCm", 168.55, false],
    ["heightCm", 230, true],
    ["heightCm", 230.1, false],
  ])("checks %s = %j (accepted: %s)", (key, value, accepted) => {
    expect(validateAnswer(key, value).success).toBe(accepted);
  });

  it.each([
    [29.9, false],
    [29.95, false],
    [30, true],
    [68.3, true],
    [68.55, false],
    [70.1, true],
    [300, true],
    [300.1, false],
  ])("checks both weight fields at %s kg (accepted: %s)", (value, accepted) => {
    expect(validateAnswer("weightKg", value).success).toBe(accepted);
    expect(validateAnswer("targetWeightKg", value).success).toBe(accepted);
  });

  it("round-trips every permitted tenth of a kilogram through validation and conversion", () => {
    for (let tenths = 300; tenths <= 3000; tenths++) {
      const kg = tenths / 10;
      expect(validateAnswer("weightKg", kg).success).toBe(true);
      expect(toTenths(kg)).toBe(tenths);
    }
  });

  it.each(["age", "heightCm", "weightKg", "targetWeightKg"])(
    "rejects invalid or non-numeric %s without coercion",
    (key) => {
      const overflow: unknown = JSON.parse("1e309");
      expect(overflow).toBe(Infinity);
      const valid = key === "heightCm" ? 165 : 70;
      for (const value of [String(valid), null, true, false, [valid], {}, -1, overflow, NaN]) {
        expect(validateAnswer(key, value).success).toBe(false);
      }
    },
  );

  it.each([
    ["sex", "Female"],
    ["goal", "loss"],
    ["activityLevel", "high"],
    ["unknown", 28],
    ["__proto__", {}],
    ["constructor", "male"],
  ])("rejects unknown keys or invalid choices for %s", (key, value) => {
    expect(validateAnswer(key, value).success).toBe(false);
  });

  it.each([
    { value: ["none"], accepted: true },
    { value: ["belly", "arms", "legs", "back", "glutes"], accepted: true },
    { value: "belly", accepted: false },
    { value: [], accepted: false },
    { value: ["shoulders"], accepted: false },
    { value: ["arms", "arms"], accepted: false },
    { value: ["none", "legs"], accepted: false },
    { value: ["belly", "arms", "legs", "back", "glutes", "none"], accepted: false },
  ])("checks focusAreas $value", ({ value, accepted }) => {
    expect(validateAnswer("focusAreas", value).success).toBe(accepted);
  });
});

describe("validateCoreAnswers", () => {
  it("requires all core fields and lists each missing key", () => {
    const result = validateCoreAnswers({ age: 28, focusAreas: ["back"] });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(result.error.issues.map(({ path }) => path[0]).sort()).toStrictEqual(
        ["sex", "goal", "activityLevel", "heightCm", "weightKg", "targetWeightKg"].sort(),
      );
    }
  });

  it("validates optional extras but returns only the core snapshot", () => {
    const expected = { success: true, data: core };
    expect(validateCoreAnswers(core)).toStrictEqual(expected);
    expect(validateCoreAnswers({ ...core, focusAreas: ["back"] })).toStrictEqual(expected);
    expect(validateCoreAnswers({ ...core, focusAreas: ["none", "back"] }).success).toBe(false);
    expect(validateCoreAnswers({ ...core, age: "28" }).success).toBe(false);
    expect(validateCoreAnswers({ ...core, unknown: 1 }).success).toBe(false);
  });
});
