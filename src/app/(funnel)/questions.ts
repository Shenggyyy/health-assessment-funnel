import {
  answersSchema,
  questionKeySchema,
  toTenths,
  type QuestionKey,
} from "@/shared/schemas/answers";
import type { Session } from "@/shared/schemas/session";

export type Answers = Session["answers"];
export type Numeric = "age" | "heightCm" | "weightKg" | "targetWeightKg";
export const order = questionKeySchema.options;
export const labels: Record<QuestionKey, string> = {
  sex: "性别",
  goal: "体重目标",
  activityLevel: "活动水平",
  age: "年龄",
  heightCm: "身高",
  weightKg: "当前体重",
  targetWeightKg: "目标体重",
  focusAreas: "关注部位",
};
export const goals = { lose: "减重", maintain: "维持体重", gain: "增重" };
export const activity = {
  sedentary: "很少活动",
  light: "轻度活动",
  moderate: "中度活动",
  active: "高强度活动",
};
export const frequency = {
  sedentary: "几乎不运动",
  light: "每周运动 1–2 次",
  moderate: "每周运动 3–4 次",
  active: "每周运动 5 次以上",
};
export const sexes = { female: "女性", male: "男性", other: "其他" };
export const areas = {
  belly: "腹部",
  arms: "手臂",
  legs: "腿部",
  back: "背部",
  glutes: "臀部",
  none: "没有特别关注的部位",
};
export const numbers = {
  age: { unit: "岁", range: "18–80 岁", hint: "年龄会影响基础代谢率的估算。", example: "28" },
  heightCm: {
    unit: "cm",
    range: "120–230 cm",
    hint: "我们会结合身高和体重计算你的身体质量指数（BMI）。",
    example: "165",
  },
  weightKg: {
    unit: "kg",
    range: "30–300 kg",
    hint: "当前体重是估算每日能量消耗和体重变化的起点。",
    example: "68.5",
  },
  targetWeightKg: {
    unit: "kg",
    range: "30–300 kg",
    hint: "目标体重将用于估算达成目标所需的时间。",
    example: "60",
  },
};
export function isNumeric(key: QuestionKey): key is Numeric {
  return Object.hasOwn(numbers, key);
}

export function answerLabel(key: QuestionKey, answers: Answers) {
  switch (key) {
    case "sex":
      return answers.sex && sexes[answers.sex];
    case "goal":
      return answers.goal && goals[answers.goal];
    case "activityLevel":
      return answers.activityLevel && activity[answers.activityLevel];
    case "focusAreas":
      return answers.focusAreas?.map((item) => areas[item]).join("、");
    default:
      return answers[key] !== undefined ? `${answers[key]} ${numbers[key].unit}` : undefined;
  }
}

export function fieldPrompt(key: QuestionKey) {
  if (!isNumeric(key))
    return key === "focusAreas"
      ? "请至少选择一项，或选择没有特别关注的部位。"
      : "请重新选择" + labels[key] + "。";
  return `请输入 ${numbers[key].range} 范围内的${key === "age" ? "整数" : "数值，最多保留一位小数"}。`;
}

export function parseNumber(key: Numeric, raw: string) {
  // 输入框只接收十进制文本，数值范围、整数与小数精度交给共享题目 schema。
  const value = /^\d+(?:\.\d+)?$/.test(raw.trim()) ? Number(raw) : NaN;
  const parsed = answersSchema.shape[key].safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

export function displayBmi(weight: number, height: number) {
  // 与后端的十分位口径相同。先转成整数，精确处理 18.45、24.95 的分界。
  const divisor = toTenths(height) ** 2;
  const numerator = toTenths(weight) * 1_000_000;
  return Math.floor((2 * numerator + divisor) / (2 * divisor)) / 10;
}

export function targetHint(target: number, answers: Answers) {
  const { weightKg: weight, heightCm: height, goal } = answers;
  if (!weight || !height || !goal) return;
  const delta = toTenths(target) - toTenths(weight);
  const bmi = displayBmi(target, height);
  if (bmi < 18.5) return "目标 BMI 低于 18.5，请调高目标体重。";
  if (goal === "lose" && delta >= 0)
    return "减重目标应低于当前体重，请调低目标体重或修改目标方向。";
  if (goal === "gain" && delta <= 0)
    return "增重目标应高于当前体重，请调高目标体重或修改目标方向。";
  if (goal === "gain" && bmi >= 25)
    return "增重目标 BMI 必须低于 25，请调低目标体重或修改目标方向。";
  if (goal === "maintain" && Math.abs(delta) > 20)
    return "维持体重时，目标与当前体重相差不能超过 2 kg。";
}
