import { expect, it } from "vitest";
import { getDb } from "@/server/db";
import { payResponseSchema } from "@/shared/schemas/payment";
import type { PatchAnswers } from "@/shared/schemas/requests";
import { fullResponseSchema, previewResponseSchema } from "@/shared/schemas/result";
import {
  core,
  createSession,
  now,
  patch,
  pay,
  read,
  readySession,
  result,
  setupFixedTime,
  submit,
} from "../helpers/funnel";

setupFixedTime();

it("saves all eight steps and unlocks the submitted plan after payment", async () => {
  const id = await createSession();
  const steps: PatchAnswers["answers"][] = [
    { sex: core.sex },
    { goal: core.goal },
    { activityLevel: core.activityLevel },
    { age: core.age },
    { heightCm: core.heightCm },
    { weightKg: core.weightKg },
    { targetWeightKg: core.targetWeightKg },
    { focusAreas: ["legs", "arms"] },
  ];
  for (const [i, answers] of steps.entries()) {
    const step = i + 1;
    const saved = await patch(id, { clientSeq: step, currentStep: step, answers });
    expect(await read(saved, 200)).toMatchObject({
      applied: Object.keys(answers),
      ignored: [],
      session: { sessionId: id, currentStep: step, maxClientSeq: step, answers },
    });
  }

  const preview = previewResponseSchema.parse(await read(await submit(id), 201));
  expect(preview.sessionId).toBe(id);
  expect(await read(await result(id), 200)).toStrictEqual(preview);
  const payment = payResponseSchema.parse(await read(await pay(id, "funnel-monthly"), 200));
  const full = fullResponseSchema.parse(await read(await result(id), 200));
  expect(full.sessionId).toBe(id);
  expect(full.subscription).toStrictEqual(payment.subscription);
  expect(full.assessment).toMatchObject({
    ...preview.assessment,
    computedAt: now.toISOString(),
    weeksToGoal: 17,
    targetDate: "2027-04-18",
  });
  expect(full.assessment.projection).toHaveLength(18);
});

it("creates one assessment and returns the same result to all concurrent submissions", async () => {
  const id = await readySession();
  const responses = await Promise.all(Array.from({ length: 4 }, () => submit(id)));
  expect(responses.map(({ status }) => status).sort()).toStrictEqual([200, 200, 200, 201]);
  const expected = previewResponseSchema.parse(await read(await result(id), 200));
  for (const response of responses) {
    expect(await read(response, response.status)).toStrictEqual(expected);
  }
  expect(await getDb().assessment.count({ where: { sessionId: id } })).toBe(1);
});

it.each(Array.from({ length: 10 }, (_, i) => i + 1))(
  "serializes PATCH against submit without a split snapshot (round %i)",
  async (round) => {
    const id = await readySession();
    const save = () => patch(id, { clientSeq: 2, answers: { weightKg: 72.3 } });
    // 交替发起顺序，但不假定数据库按这个顺序授予行锁。
    const saveFirst = round % 2 === 1;
    const [first, second] = await Promise.all(
      saveFirst ? [save(), submit(id)] : [submit(id), save()],
    );
    const [saved, submitted] = saveFirst ? [first, second] : [second, first];
    const applied = saved.status === 200;
    if (applied) {
      expect(await read(saved, 200)).toMatchObject({
        applied: ["weightKg"],
        ignored: [],
        session: { status: "in_progress", answers: { weightKg: 72.3 } },
      });
    } else {
      expect(await read(saved, 409)).toMatchObject({ error: { code: "SESSION_COMPLETED" } });
    }

    const expected = { ...core, weightKg: applied ? 72.3 : core.weightKg };
    const preview = previewResponseSchema.parse(await read(submitted, 201));
    expect(preview.assessment.currentWeightKg).toBe(expected.weightKg);

    const db = getDb();
    const state = () =>
      db.quizSession.findUniqueOrThrow({
        where: { id },
        include: { answers: { orderBy: { questionKey: "asc" } } },
      });
    const completed = await state();
    expect(completed).toMatchObject({
      status: "completed",
      completedAt: now,
      maxClientSeq: applied ? 2 : 1,
    });
    expect(completed.answers).toHaveLength(7);
    const pairs = completed.answers.map(({ questionKey, value }): [string, unknown] => [
      questionKey,
      value,
    ]);
    expect(Object.fromEntries(pairs)).toStrictEqual(expected);
    const snapshot = await db.assessment.findUniqueOrThrow({ where: { sessionId: id } });
    expect({
      sex: snapshot.sex,
      goal: snapshot.goal,
      activityLevel: snapshot.activityLevel,
      age: snapshot.age,
      heightCm: snapshot.heightCm.toNumber(),
      weightKg: snapshot.weightKg.toNumber(),
      targetWeightKg: snapshot.targetWeightKg.toNumber(),
    }).toStrictEqual(expected);

    const late = await patch(id, { clientSeq: 3, answers: { age: 33, weightKg: 71.1 } });
    expect(await read(late, 409)).toMatchObject({ error: { code: "SESSION_COMPLETED" } });
    expect(await state()).toStrictEqual(completed);
  },
);
