import { beforeEach, expect, it } from "vitest";
import { seedDemoSessions } from "../../prisma/seed";
import { getDb } from "@/server/db";
import { getResult } from "@/server/services/assessment.service";
import { clearTables } from "../helpers/database";

const db = getDb();
const paid = "00000000-0000-4000-8000-000000000001";
const unpaid = "00000000-0000-4000-8000-000000000002";
const start = new Date("2026-12-20T12:34:56.789Z");
const end = new Date("2027-01-19T12:34:56.789Z");

beforeEach(clearTables);

async function snapshot() {
  return db.user.findMany({
    orderBy: { id: "asc" },
    include: {
      sessions: {
        include: { answers: { orderBy: { questionKey: "asc" } }, assessment: true },
      },
      subscription: true,
      payments: true,
    },
  });
}

it("两位演示用户的权限隔离，重复执行不改写六张表，到期也不会自动续期", async () => {
  const expected = [
    { sessionId: paid, access: "full" },
    { sessionId: unpaid, access: "preview" },
  ];
  expect(await seedDemoSessions(start)).toEqual(expected);
  const users = await snapshot();
  expect(users).toHaveLength(2);
  for (const user of users) {
    expect(user.sessions).toHaveLength(1);
    const [session] = user.sessions;
    expect(session).toMatchObject({ status: "completed", currentStep: 8, maxClientSeq: 1 });
    expect(session.answers).toHaveLength(8);
    expect(session.assessment?.createdAt).toEqual(start);
    if (session.id === paid) {
      expect(session.assessment).toMatchObject({ dailyCalories: 1450, weeksToGoal: 17 });
      expect(user.subscription?.currentPeriodEnd).toEqual(end);
      expect(user.payments).toHaveLength(1);
      expect(user.payments[0]).toMatchObject({
        sessionId: paid,
        subscriptionId: user.subscription?.id,
      });
    } else {
      expect(session.id).toBe(unpaid);
      expect(user.subscription).toBeNull();
      expect(user.payments).toEqual([]);
    }
  }
  expect(await seedDemoSessions(new Date(end.getTime() - 1))).toEqual(expected);
  expect(await snapshot()).toEqual(users);
  await seedDemoSessions(end);
  expect((await getResult(paid, end)).access).toBe("preview");
  expect(await snapshot()).toEqual(users);
});

it("固定 ID 已被其他会话占用时拒绝接管，不替它提交或支付", async () => {
  await db.quizSession.create({ data: { id: paid, user: { create: {} } } });
  const original = await snapshot();
  await expect(seedDemoSessions(start)).rejects.toThrow("Demo session ID is already in use");
  expect(await snapshot()).toEqual(original);
});
