import { isDeepStrictEqual } from "node:util";
import { getDb } from "@/server/db";
import { getResult, submitAssessment } from "@/server/services/assessment.service";
import { pay } from "@/server/services/payment.service";
import { answersSchema } from "@/shared/schemas/answers";
import { paySchema } from "@/shared/schemas/requests";

const demos = [
  {
    sessionId: "00000000-0000-4000-8000-000000000001",
    userId: "00000000-0000-4000-8000-000000000101",
    paid: true,
    answers: answersSchema.parse({
      sex: "female",
      goal: "lose",
      activityLevel: "light",
      age: 28,
      heightCm: 165,
      weightKg: 68.5,
      targetWeightKg: 60,
      focusAreas: ["belly"],
    }),
  },
  {
    sessionId: "00000000-0000-4000-8000-000000000002",
    userId: "00000000-0000-4000-8000-000000000102",
    paid: false,
    answers: answersSchema.parse({
      sex: "male",
      goal: "gain",
      activityLevel: "moderate",
      age: 32,
      heightCm: 180,
      weightKg: 65,
      targetWeightKg: 70,
      focusAreas: ["arms", "back"],
    }),
  },
];

export async function seedDemoSessions(now: Date) {
  const results = [];
  for (const { sessionId, userId, answers, paid } of demos) {
    // 固定 ID 无法通过匿名创建接口指定。新会话、用户和一批答案原子写入，
    // 进度等同于一次 clientSeq=1 的完整 PATCH。重跑不覆盖已保存的数据。
    const rows = Object.entries(answers).map(([questionKey, value]) => ({
      questionKey,
      value,
      clientSeq: 1,
    }));
    const session = await getDb().quizSession.upsert({
      where: { id: sessionId },
      update: {},
      create: {
        id: sessionId,
        user: { create: { id: userId } },
        currentStep: rows.length,
        maxClientSeq: 1,
        answers: { createMany: { data: rows } },
      },
      select: { userId: true, answers: { select: { questionKey: true, value: true } } },
    });
    const stored = Object.fromEntries(session.answers.map((row) => [row.questionKey, row.value]));
    if (session.userId !== userId || !isDeepStrictEqual(stored, answers)) {
      throw new Error("Demo session ID is already in use");
    }

    // 提交服务会返回原快照，固定支付键只在首次成功写入时增加 30 天。
    await submitAssessment(sessionId, now);
    if (paid) {
      await pay(paySchema.parse({ sessionId, idempotencyKey: "seed-paid-monthly-v1" }), now);
    }
    const { access } = await getResult(sessionId, now);
    results.push({ sessionId, access });
  }
  return results;
}

if (import.meta.main) {
  // Prisma CLI 与现有 service 必须指向同一库。仅在种子子进程内切换。
  const direct = process.env.DIRECT_URL;
  if (!direct) throw new Error("DIRECT_URL is required");
  process.env.DATABASE_URL = direct;
  try {
    const results = await seedDemoSessions(new Date());
    for (const { sessionId, access } of results) console.info(sessionId, access);
  } catch {
    // 数据库异常可能携带连接信息，禁止把异常原文写到终端。
    for (const { sessionId } of demos) console.error(sessionId, "error");
    process.exitCode = 1;
  } finally {
    await getDb().$disconnect();
  }
}
