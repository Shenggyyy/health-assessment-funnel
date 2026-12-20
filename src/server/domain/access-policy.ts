import type { Subscription } from "@/shared/schemas/result";

export function hasActiveSubscription(subscription: Subscription | null, now: Date): boolean {
  return subscription?.status === "active" && subscription.currentPeriodEnd > now;
}
