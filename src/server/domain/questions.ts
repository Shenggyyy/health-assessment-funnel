import {
  answersSchema,
  completeAnswersSchema,
  coreAnswersSchema,
  questionKeySchema,
  type QuestionKey,
} from "@/shared/schemas/answers";

function question(key: QuestionKey, step: number, type: "single" | "number" | "multiple") {
  return {
    key,
    step,
    kind: Object.hasOwn(coreAnswersSchema.shape, key) ? "core" : "extra",
    type,
    schema: answersSchema.shape[key],
  };
}

export const questions = [
  question("sex", 1, "single"),
  question("goal", 2, "single"),
  question("activityLevel", 3, "single"),
  question("age", 4, "number"),
  question("heightCm", 5, "number"),
  question("weightKg", 6, "number"),
  question("targetWeightKg", 7, "number"),
  question("focusAreas", 8, "multiple"),
];

export function validateAnswer(key: unknown, value: unknown) {
  const parsed = questionKeySchema.safeParse(key);
  if (!parsed.success) return parsed;
  return answersSchema.shape[parsed.data].safeParse(value);
}

export function validateCoreAnswers(answers: unknown) {
  return completeAnswersSchema.safeParse(answers);
}
