import type { Prisma, QuizSession } from "@/generated/prisma/client";
import { getDb } from "@/server/db";
import type { QuestionKey } from "@/shared/schemas/answers";
import type { PatchAnswers } from "@/shared/schemas/requests";
import type { AnswerValue } from "@/shared/schemas/session";

type Tx = Prisma.TransactionClient;

export function createSessionWithUser() {
  return getDb().$transaction(async (tx) => {
    const user = await tx.user.create({ data: {}, select: { id: true } });
    return tx.quizSession.create({
      data: { userId: user.id },
      select: { id: true, status: true, currentStep: true, maxClientSeq: true },
    });
  });
}

export function withLockedSession<T>(
  sessionId: string,
  work: (tx: Tx, status: QuizSession["status"] | undefined) => Promise<T>,
) {
  return getDb().$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<Pick<QuizSession, "status">[]>`
      SELECT status::text AS status FROM quiz_sessions
      WHERE id = ${sessionId}::uuid FOR UPDATE
    `;
    return work(tx, row?.status);
  });
}

export async function upsertAnswer(
  tx: Tx,
  sessionId: string,
  key: QuestionKey,
  value: AnswerValue,
  clientSeq: number,
) {
  const written = await tx.$queryRaw<{ question_key: string }[]>`
    INSERT INTO quiz_answers (session_id, question_key, value, client_seq, updated_at)
    VALUES (${sessionId}::uuid, ${key}, ${JSON.stringify(value)}::jsonb, ${clientSeq}::int, now())
    ON CONFLICT (session_id, question_key) DO UPDATE
      SET value = EXCLUDED.value, client_seq = EXCLUDED.client_seq, updated_at = now()
      WHERE quiz_answers.client_seq < EXCLUDED.client_seq
    RETURNING question_key
  `;
  return written.length > 0;
}

export function updateProgress(
  tx: Tx,
  sessionId: string,
  { currentStep, clientSeq }: PatchAnswers,
) {
  return tx.$executeRaw`
    UPDATE quiz_sessions
    SET current_step = COALESCE(${currentStep ?? null}::int, current_step),
        max_client_seq = ${clientSeq}::int, updated_at = now()
    WHERE id = ${sessionId}::uuid
      AND status = 'in_progress' AND max_client_seq < ${clientSeq}::int
  `;
}

export type SessionRow = Pick<
  QuizSession,
  "status" | "currentStep" | "maxClientSeq" | "completedAt"
> & {
  sessionId: string;
  answers: Record<string, unknown>;
};

// GET 也用单条查询，让进度和所有答案来自同一个 PostgreSQL 语句快照。
export async function findSession(sessionId: string, tx: Tx = getDb()) {
  const [row] = await tx.$queryRaw<SessionRow[]>`
    SELECT s.id AS "sessionId", s.status::text AS status, s.current_step AS "currentStep",
           s.max_client_seq AS "maxClientSeq", s.completed_at AS "completedAt",
           COALESCE((
             SELECT jsonb_object_agg(a.question_key, a.value)
             FROM quiz_answers a WHERE a.session_id = s.id
           ), '{}'::jsonb) AS answers
    FROM quiz_sessions s WHERE s.id = ${sessionId}::uuid
  `;
  return row ?? null;
}
