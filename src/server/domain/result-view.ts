import {
  fullResponseSchema,
  lockedFieldSchema,
  previewResponseSchema,
  type ComputedAssessment,
  type FullResponse,
  type PreviewResponse,
  type Subscription,
} from "@/shared/schemas/result";

type SessionAssessment = ComputedAssessment & Pick<PreviewResponse, "sessionId">;

function visibleFields(assessment: SessionAssessment): PreviewResponse["assessment"] {
  return {
    bmi: assessment.bmi,
    bmiCategory: assessment.bmiCategory,
    goal: assessment.goal,
    currentWeightKg: assessment.weightKg,
    targetWeightKg: assessment.targetWeightKg,
  };
}

export function toPreview(assessment: SessionAssessment): PreviewResponse {
  return previewResponseSchema.parse({
    access: "preview",
    sessionId: assessment.sessionId,
    assessment: visibleFields(assessment),
    locked: lockedFieldSchema.options,
    paywall: {
      message: "解锁你的完整计划：目标日期、每日热量建议和体重预测曲线",
      payEndpoint: "/api/pay",
    },
  });
}

// 调用方先用 hasActiveSubscription(subscription, now) 判断访问权限。
export function toFull(assessment: SessionAssessment, subscription: Subscription): FullResponse {
  return fullResponseSchema.parse({
    access: "full",
    sessionId: assessment.sessionId,
    assessment: {
      ...visibleFields(assessment),
      bmr: assessment.bmr,
      tdee: assessment.tdee,
      dailyCalories: assessment.dailyCalories,
      weeklyRateKg: assessment.weeklyRateKg,
      weeksToGoal: assessment.weeksToGoal,
      targetDate: assessment.targetDate,
      projection: assessment.projection,
      algorithmVersion: assessment.algorithmVersion,
      computedAt: assessment.computedAt,
    },
    subscription: {
      status: subscription.status,
      currentPeriodEnd: subscription.currentPeriodEnd.toISOString(),
    },
  });
}
