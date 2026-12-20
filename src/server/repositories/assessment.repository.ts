import type { Assessment, Prisma } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import { computedAssessmentSchema, type ComputedAssessment } from "@/shared/schemas/result";

export async function storeAssessment(
  tx: Prisma.TransactionClient,
  sessionId: string,
  assessment: ComputedAssessment,
  now: Date,
) {
  // computedAt 对应 created_at，日期列固定写入 UTC 零点。
  const { computedAt, targetDate, ...snapshot } = assessment;
  if (computedAt !== now.toISOString()) throw new Error("Assessment timestamp mismatch");
  await tx.assessment.create({
    data: {
      ...snapshot,
      sessionId,
      createdAt: now,
      targetDate: new Date(`${targetDate}T00:00:00.000Z`),
    },
    select: { id: true },
  });
  const updated = await tx.$executeRaw`
    UPDATE quiz_sessions
    SET status = 'completed', completed_at = ${now}, updated_at = ${now}
    WHERE id = ${sessionId}::uuid AND status = 'in_progress'
  `;
  if (updated !== 1) throw new Error("Locked session could not be completed");
}

function readAssessment({ createdAt, ...row }: Omit<Assessment, "id" | "sessionId">) {
  // 同时校验 JSONB 中的每个曲线点，损坏的存量结果不能当成请求参数错误。
  return computedAssessmentSchema.parse({
    ...row,
    heightCm: row.heightCm.toNumber(),
    weightKg: row.weightKg.toNumber(),
    targetWeightKg: row.targetWeightKg.toNumber(),
    bmi: row.bmi.toNumber(),
    weeklyRateKg: row.weeklyRateKg.toNumber(),
    targetDate: row.targetDate.toISOString().slice(0, 10),
    computedAt: createdAt.toISOString(),
  });
}

export async function findSessionResult(sessionId: string, tx: Prisma.TransactionClient = getDb()) {
  const row = await tx.quizSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      status: true,
      assessment: { omit: { id: true, sessionId: true } },
      user: { select: { subscription: { select: { status: true, currentPeriodEnd: true } } } },
    },
  });
  if (!row) return null;
  return {
    sessionId: row.id,
    status: row.status,
    assessment: row.assessment && readAssessment(row.assessment),
    subscription: row.user.subscription,
  };
}
