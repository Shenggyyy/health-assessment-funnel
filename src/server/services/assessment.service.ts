import { hasActiveSubscription } from "@/server/domain/access-policy";
import { computeAssessment, validateAssessmentInput } from "@/server/domain/assessment";
import { questions, validateCoreAnswers } from "@/server/domain/questions";
import { toFull, toPreview } from "@/server/domain/result-view";
import { AppError } from "@/server/http/errors";
import { findSessionResult, storeAssessment } from "@/server/repositories/assessment.repository";
import { findSession, withLockedSession } from "@/server/repositories/session.repository";

function checkAnswers(answers: Record<string, unknown>) {
  const core = validateCoreAnswers(answers);
  if (!core.success) {
    const missing = questions.filter(
      ({ kind, key }) => kind === "core" && !Object.hasOwn(answers, key),
    );
    if (missing.length) {
      throw new AppError(
        "INCOMPLETE_ANSWERS",
        missing.map(({ key }) => ({
          path: `answers.${key}`,
          issue: "缺少必答题",
        })),
      );
    }
    // 已保存的单题本应在 PATCH 时通过校验。
    throw core.error;
  }
  const input = validateAssessmentInput(core.data);
  if (!input.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      input.error.issues.map(({ path, message }) => ({
        path: ["answers", ...path].join("."),
        issue: message,
      })),
    );
  }
  return input.data;
}

function resultView(row: Awaited<ReturnType<typeof findSessionResult>>, now: Date) {
  if (!row) throw new AppError("SESSION_NOT_FOUND");
  if (row.status !== "completed") throw new AppError("ASSESSMENT_NOT_READY");
  if (!row.assessment) throw new Error("Completed session has no assessment");
  const assessment = { sessionId: row.sessionId, ...row.assessment };
  const { subscription } = row;
  return subscription && hasActiveSubscription(subscription, now)
    ? toFull(assessment, subscription)
    : toPreview(assessment);
}

export async function getResult(sessionId: string, now: Date) {
  return resultView(await findSessionResult(sessionId), now);
}

export function submitAssessment(sessionId: string, now: Date) {
  return withLockedSession(sessionId, async (tx, status) => {
    if (!status) throw new AppError("SESSION_NOT_FOUND");
    const created = status === "in_progress";
    if (created) {
      const session = await findSession(sessionId, tx);
      if (!session) throw new Error("Locked session disappeared");
      const input = checkAnswers(session.answers);
      await storeAssessment(tx, sessionId, computeAssessment(input, now), now);
    }
    // 首次和重放都在锁内读取持久化快照，按本次请求时的权限组装响应。
    const result = resultView(await findSessionResult(sessionId, tx), now);
    return { created, result };
  });
}
