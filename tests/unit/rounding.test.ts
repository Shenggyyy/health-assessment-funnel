import { describe, expect, it } from "vitest";
import { ceilRatio, roundRatio } from "@/server/domain/rounding";

describe("roundRatio", () => {
  // 以 0.1 为单位舍入，例如 24.95 → 25.0，-24.95 → -25.0。
  it.each([
    [2494, 10, 249],
    [2495, 10, 250],
    [2496, 10, 250],
    [-2494, 10, -249],
    [-2495, 10, -250],
    [-2496, 10, -250],
    [1, 2, 1],
    [-1, 2, -1],
    [-1, 3, 0],
    [0, 3, 0],
    [12, 3, 4],
  ])("rounds %i / %i to %i", (numerator, denominator, expected) => {
    expect(roundRatio(numerator, denominator)).toBe(expected);
  });
});

it.each([
  // 差额从 0.1 kg 换算为 0.01 kg 后再除，70.2 → 70 恰好两周，8.2 kg 恰好 82 周。
  [(702 - 700) * 10, 10, 2],
  [820, 10, 82],
  [821, 10, 83],
  [1, 25, 1],
  [0, 25, 0],
  [-26, 25, -1],
])("ceilRatio(%i, %i) returns %i", (numerator, denominator, expected) => {
  expect(ceilRatio(numerator, denominator)).toBe(expected);
});

it.each([
  [1, 0],
  [1, -1],
  [1, 1.5],
  [0.1, 1],
  [Number.MAX_SAFE_INTEGER + 1, 1],
])("rejects invalid integer ratios %s / %s", (numerator, denominator) => {
  expect(() => roundRatio(numerator, denominator)).toThrow(RangeError);
  expect(() => ceilRatio(numerator, denominator)).toThrow(RangeError);
});
