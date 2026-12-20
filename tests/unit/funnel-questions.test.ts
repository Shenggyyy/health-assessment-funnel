import { expect, it } from "vitest";
import { displayBmi, parseNumber, targetHint, type Numeric } from "@/app/(funnel)/questions";

it.each<[Numeric, string, number | undefined]>([
  ["age", "17", undefined],
  ["age", "28.0", 28],
  ["age", "28.5", undefined],
  ["heightCm", "230", 230],
  ["heightCm", "230.1", undefined],
  ["weightKg", " 68.3 ", 68.3],
  ["weightKg", "68.55", undefined],
  ["targetWeightKg", "1e2", undefined],
  ["targetWeightKg", "", undefined],
])("数值题 %s 输入 %s 按共享规则校验", (field, raw, expected) => {
  expect(parseNumber(field, raw)).toBe(expected);
});

// 身高 2 米，体重除以 4。18.45 和 24.95 分别进位至 18.5、25.0。
it.each([
  [73.7, 18.4, "低于 18.5"],
  [73.8, 18.5, undefined],
  [99.7, 24.9, undefined],
  [99.8, 25, "低于 25"],
] as const)("目标 %s kg 显示的 BMI 与增重提示一致", (weight, bmi, warning) => {
  expect(displayBmi(weight, 200)).toBe(bmi);
  const hint = targetHint(weight, { heightCm: 200, weightKg: 70, goal: "gain" });
  if (warning) expect(hint).toContain(warning);
  else expect(hint).toBeUndefined();
});

it.each([
  ["lose", 70.1, true],
  ["gain", 70.1, true],
  ["maintain", 68.1, false],
  ["maintain", 72.1, false],
  ["maintain", 68, true],
  ["maintain", 72.2, true],
] as const)("目标 %s 从 70.1 到 %s kg 的方向提示", (goal, target, warned) => {
  const hint = targetHint(target, { heightCm: 175, weightKg: 70.1, goal });
  expect(Boolean(hint)).toBe(warned);
});
