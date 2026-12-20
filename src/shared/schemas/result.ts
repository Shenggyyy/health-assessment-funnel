import { z } from "zod";
import { coreAnswersSchema, toTenths } from "./answers";

const { goal, weightKg, targetWeightKg } = coreAnswersSchema.shape;
const bmiFields = {
  bmi: z
    .number()
    .positive()
    .refine((value) => toTenths(value) / 10 === value),
  bmiCategory: z.enum(["underweight", "normal", "overweight", "obese"]),
};
const pointSchema = z
  .object({ week: z.int().nonnegative(), date: z.iso.date(), weightKg })
  .strict();
const planFields = {
  bmr: z.int().positive(),
  tdee: z.int().positive(),
  dailyCalories: z.int().positive().multipleOf(10),
  weeklyRateKg: z.number().min(0).max(0.5).multipleOf(0.01),
  weeksToGoal: z.int().nonnegative(),
  targetDate: z.iso.date(),
  projection: z.array(pointSchema).min(1).max(53),
  algorithmVersion: z.literal("v1"),
  computedAt: z.iso.datetime(),
};

// 计算结果保留输入快照。对外响应单独定义，不包含性别、年龄等原始输入。
export const computedAssessmentSchema = coreAnswersSchema
  .extend({ ...bmiFields, ...planFields })
  .strict();
const visibleAssessmentSchema = z
  .object({ ...bmiFields, goal, currentWeightKg: weightKg, targetWeightKg })
  .strict();

export const lockedFieldSchema = z.enum([
  "targetDate",
  "weeksToGoal",
  "dailyCalories",
  "bmr",
  "tdee",
  "weeklyRateKg",
  "projection",
]);

export const previewResponseSchema = z
  .object({
    access: z.literal("preview"),
    sessionId: z.uuid(),
    assessment: visibleAssessmentSchema,
    locked: z.array(lockedFieldSchema),
    paywall: z.object({ message: z.string().min(1), payEndpoint: z.literal("/api/pay") }).strict(),
  })
  .strict();

export const fullResponseSchema = z
  .object({
    access: z.literal("full"),
    sessionId: z.uuid(),
    assessment: visibleAssessmentSchema.extend(planFields).strict(),
    subscription: z
      .object({ status: z.literal("active"), currentPeriodEnd: z.iso.datetime() })
      .strict(),
  })
  .strict();

export const subscriptionSchema = z
  .object({
    status: z.enum(["active", "canceled", "expired"]),
    currentPeriodEnd: z.date(),
  })
  .strict();

export type ComputedAssessment = z.infer<typeof computedAssessmentSchema>;
export type PreviewResponse = z.infer<typeof previewResponseSchema>;
export type FullResponse = z.infer<typeof fullResponseSchema>;
export type Subscription = z.infer<typeof subscriptionSchema>;
