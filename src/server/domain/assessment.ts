import { coreAnswersSchema, toTenths, type CoreAnswers } from "@/shared/schemas/answers";
import type { ComputedAssessment } from "@/shared/schemas/result";
import { ceilRatio, roundRatio } from "./rounding";

const bmrOffset = { male: 5, female: -161, other: -78 };
const calorieFloor = { male: 1500, female: 1200, other: 1350 };
const activityThousandths = { sedentary: 1200, light: 1375, moderate: 1550, active: 1725 };
const weekMs = 7 * 24 * 60 * 60 * 1000;

// 体重按 0.1 kg、身高按 mm 计。分类和目标校验共用这个已舍入的 BMI × 10。
function bmiTenths(weightTenths: number, heightMm: number): number {
  return roundRatio(weightTenths * 1_000_000, heightMm * heightMm);
}

function category(bmi: number): ComputedAssessment["bmiCategory"] {
  if (bmi < 185) return "underweight";
  if (bmi < 250) return "normal";
  if (bmi < 300) return "overweight";
  return "obese";
}

const assessmentInputSchema = coreAnswersSchema.superRefine((input, ctx) => {
  // 范围、精度检查失败时，无需再用非法身高或体重计算 BMI。
  if (ctx.issues.length > 0) return;
  const target = toTenths(input.targetWeightKg);
  const delta = target - toTenths(input.weightKg);
  const targetBmi = bmiTenths(target, toTenths(input.heightCm));
  function issue(message: string) {
    ctx.addIssue({ code: "custom", path: ["targetWeightKg"], message });
  }
  if (input.goal === "lose" && delta >= 0) issue("减重时目标体重必须小于当前体重");
  if (input.goal === "gain" && delta <= 0) issue("增重时目标体重必须大于当前体重");
  if (input.goal === "maintain" && Math.abs(delta) > 20) issue("维持体重时差值不能超过 2 kg");
  if (targetBmi < 185) issue("目标 BMI 不能低于 18.5");
  if (input.goal === "gain" && targetBmi >= 250) issue("增重时目标 BMI 必须低于 25");
});

export function validateAssessmentInput(input: unknown) {
  return assessmentInputSchema.safeParse(input);
}

function dailyCalories({ goal, sex }: CoreAnswers, tdee: number): number {
  let calories = tdee;
  if (goal === "lose") calories = Math.max(calorieFloor[sex], tdee - 500);
  if (goal === "gain") calories += 300;
  return roundRatio(calories, 10) * 10;
}

function weeklyRateHundredths(goal: CoreAnswers["goal"], weightTenths: number): number {
  if (goal === "maintain") return 0;
  if (goal === "gain") return 25;
  // 体重的 1% 换成 0.01 kg 后，数值等于以 kg 表示的体重。
  return Math.min(50, roundRatio(weightTenths, 10));
}

function project(
  startTenths: number,
  targetTenths: number,
  weeks: number,
  now: Date,
): ComputedAssessment["projection"] {
  const dateAt = (week: number) =>
    new Date(now.getTime() + week * weekMs).toISOString().slice(0, 10);
  if (weeks === 0) return [{ week: 0, date: dateAt(0), weightKg: startTenths / 10 }];

  const intervals = Math.min(weeks, 52);
  return Array.from({ length: intervals + 1 }, (_, index) => {
    const week = roundRatio(index * weeks, intervals);
    // 按实际周次插值，在最终体重上舍入一次，避免逐周累积误差。
    const weight = roundRatio(startTenths * (weeks - week) + targetTenths * week, weeks);
    return { week, date: dateAt(week), weightKg: weight / 10 };
  });
}

export function computeAssessment(input: CoreAnswers, now: Date): ComputedAssessment {
  const answers = assessmentInputSchema.parse(input);
  const { sex, age, activityLevel, goal } = answers;
  const weight = toTenths(answers.weightKg);
  const target = toTenths(answers.targetWeightKg);
  const heightMm = toTenths(answers.heightCm);
  const bmi = bmiTenths(weight, heightMm);

  // 10 × kg 就是以 0.1 kg 计的体重，6.25 × cm = 5 × mm / 8。
  const bmr = roundRatio((weight - 5 * age + bmrOffset[sex]) * 8 + 5 * heightMm, 8);
  const tdee = roundRatio(bmr * activityThousandths[activityLevel], 1000);
  const rate = weeklyRateHundredths(goal, weight);
  const weeksToGoal = rate === 0 ? 0 : ceilRatio(Math.abs(target - weight) * 10, rate);
  const projection = project(weight, target, weeksToGoal, now);

  return {
    ...answers,
    algorithmVersion: "v1",
    computedAt: now.toISOString(),
    bmi: bmi / 10,
    bmiCategory: category(bmi),
    bmr,
    tdee,
    dailyCalories: dailyCalories(answers, tdee),
    weeklyRateKg: rate / 100,
    weeksToGoal,
    targetDate: projection[projection.length - 1].date,
    projection,
  };
}
