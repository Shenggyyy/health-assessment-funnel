import { z } from "zod";

// 仅用于把非负测量值转成 0.1 kg 或 0.1 cm 的整数单位。
export function toTenths(value: number) {
  return Math.round(value * 10);
}

function measurement(min: number, max: number) {
  return z
    .number()
    .min(min)
    .max(max)
    .refine((value) => toTenths(value) / 10 === value, "Expected at most one decimal place");
}

const weightSchema = measurement(30, 300);
export const coreAnswersSchema = z
  .object({
    sex: z.enum(["female", "male", "other"]),
    goal: z.enum(["lose", "maintain", "gain"]),
    activityLevel: z.enum(["sedentary", "light", "moderate", "active"]),
    age: z.int().min(18).max(80),
    heightCm: measurement(120, 230),
    weightKg: weightSchema,
    targetWeightKg: weightSchema,
  })
  .strict();

const focusAreasSchema = z
  .array(z.enum(["belly", "arms", "legs", "back", "glutes", "none"]))
  .min(1)
  .max(5)
  .refine((areas) => new Set(areas).size === areas.length, "Duplicate focus area")
  .refine((areas) => !areas.includes("none") || areas.length === 1, "Select none on its own");

export const answersSchema = z
  .object({ ...coreAnswersSchema.shape, focusAreas: focusAreasSchema })
  .strict();

export const questionKeySchema = answersSchema.keyof();
export const completeAnswersSchema = answersSchema
  .partial({ focusAreas: true })
  .strict()
  // 提交时校验所有已答题目，计算和快照只使用 core。
  .transform((answers): CoreAnswers => ({
    sex: answers.sex,
    goal: answers.goal,
    activityLevel: answers.activityLevel,
    age: answers.age,
    heightCm: answers.heightCm,
    weightKg: answers.weightKg,
    targetWeightKg: answers.targetWeightKg,
  }));

export type CoreAnswers = z.infer<typeof coreAnswersSchema>;
export type QuestionKey = z.infer<typeof questionKeySchema>;
