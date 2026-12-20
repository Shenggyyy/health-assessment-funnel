import { expect, it } from "vitest";
import { hasActiveSubscription } from "@/server/domain/access-policy";
import type { Subscription } from "@/shared/schemas/result";

const now = new Date("2026-12-20T23:30:00-08:00");

it.each<[Subscription["status"], number, boolean]>([
  ["active", 1, true],
  ["active", 0, false],
  ["active", -1, false],
  ["canceled", 1, false],
  ["expired", 1, false],
])("%s, period ends at now + %i ms → %s", (status, offset, expected) => {
  const currentPeriodEnd = new Date(now.getTime() + offset);
  expect(hasActiveSubscription({ status, currentPeriodEnd }, now)).toBe(expected);
});

it("denies access without a subscription", () => {
  expect(hasActiveSubscription(null, now)).toBe(false);
});
