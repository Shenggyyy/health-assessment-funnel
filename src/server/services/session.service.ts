import { questions, validateAnswer } from "@/server/domain/questions";
import { AppError } from "@/server/http/errors";
import {
  createSessionWithUser,
  findSession,
  updateProgress,
  upsertAnswer,
  withLockedSession,
  type SessionRow,
} from "@/server/repositories/session.repository";
import type { QuestionKey } from "@/shared/schemas/answers";
import type { PatchAnswers } from "@/shared/schemas/requests";
import {
  createdSessionSchema,
  sessionProgressSchema,
  type AnswerValue,
  type PatchResponse,
  type Session,
} from "@/shared/schemas/session";

export async function createSession() {
  const { id, ...progress } = await createSessionWithUser();
  return createdSessionSchema.parse({ sessionId: id, ...progress, answers: {} });
}

function sessionView(row: SessionRow | null): Session {
  if (!row) throw new AppError("SESSION_NOT_FOUND");
  const { answers: stored, completedAt, ...progress } = row;
  const answers: Record<string, AnswerValue> = {};
  for (const [key, value] of Object.entries(stored)) {
    // JSONB 不保证每题的类型。库中坏数据是内部错误，不能归为客户端的 422。
    const answer = validateAnswer(key, value);
    if (!answer.success) throw answer.error;
    answers[key] = answer.data;
  }
  return {
    ...sessionProgressSchema.parse({
      ...progress,
      completedAt: completedAt?.toISOString() ?? null,
    }),
    answers,
  };
}

export async function getSession(sessionId: string) {
  return sessionView(await findSession(sessionId));
}

export function saveAnswers(sessionId: string, patch: PatchAnswers): Promise<PatchResponse> {
  return withLockedSession(sessionId, async (tx, status) => {
    if (!status) throw new AppError("SESSION_NOT_FOUND");
    if (status === "completed") throw new AppError("SESSION_COMPLETED");

    // 旧请求仍可能带有某道题的最新答案，不能用会话最大序号提前丢弃整批。
    const applied: QuestionKey[] = [];
    const ignored: QuestionKey[] = [];
    for (const { key } of questions) {
      const value = patch.answers[key];
      if (value === undefined) continue;
      const saved = await upsertAnswer(tx, sessionId, key, value, patch.clientSeq);
      if (saved) applied.push(key);
      else ignored.push(key);
    }
    await updateProgress(tx, sessionId, patch);
    const session = sessionView(await findSession(sessionId, tx));
    return { applied, ignored, session };
  });
}
