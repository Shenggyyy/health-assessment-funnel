import { expect, test } from "@playwright/test";
import { patchAnswersSchema, paySchema } from "../../src/shared/schemas/requests";
import { previewResponseSchema } from "../../src/shared/schemas/result";
import { patchResponseSchema } from "../../src/shared/schemas/session";

test("手机端答题、刷新恢复、查看预览和模拟支付", async ({ page }) => {
  const press = (name: string | RegExp) => page.getByRole("button", { name }).click();
  async function enter(name: RegExp, value: string) {
    await page.getByRole("textbox", { name }).fill(value);
    await press("下一步");
  }

  await page.goto("/");
  await press("开始测评");
  await press(/女性/);
  await press(/减重/);
  await press(/轻度活动/);
  await press("继续");

  await page.getByRole("textbox", { name: /年龄/ }).fill("17");
  await expect(page.getByRole("button", { name: "下一步" })).toBeDisabled();

  // 等到后端确认第 4 题，先看到第 5 题，再验证刷新恢复到同一位置。
  const savedAge = page.waitForResponse((response) => {
    const request = response.request();
    return (
      request.method() === "PATCH" &&
      request.url().endsWith("/answers") &&
      patchAnswersSchema.safeParse(request.postDataJSON()).data?.currentStep === 4
    );
  });
  await enter(/年龄/, "28");
  expect((await savedAge).status()).toBe(200);
  await expect(page.getByRole("textbox", { name: /身高/ })).toBeVisible();
  await expect(page.getByText("正在保存…")).toBeHidden();
  await page.reload();

  const firstAfterReload = page.waitForRequest("**/answers");
  await enter(/身高/, "165");
  expect(patchAnswersSchema.parse((await firstAfterReload).postDataJSON()).clientSeq).toBe(5);
  await enter(/当前体重/, "68.5");
  await enter(/目标体重/, "60");
  await press("继续");
  await page.getByRole("checkbox", { name: /腹部/ }).check();
  await press("下一步");
  await expect(page.getByRole("button", { name: "提交测评" })).toBeEnabled();
  await page.reload();
  const preview = page.waitForResponse("**/result");
  await press("提交测评");

  await expect(page.getByText("25.2", { exact: true })).toBeVisible();
  const locked = previewResponseSchema.parse(await (await preview).json());
  await expect(page.getByText(/1450/)).toHaveCount(0);
  await press("解锁完整计划");

  // 第一次请求模拟断网，重试走真实接口，两个请求必须复用同一个幂等键。
  const keys: string[] = [];
  await page.route("**/api/pay", async (route) => {
    keys.push(paySchema.parse(route.request().postDataJSON()).idempotencyKey);
    if (keys.length === 1) return route.abort("internetdisconnected");
    // 支付尚未响应时用户切回标签页，不能用旧的预览覆盖支付结果。
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    return route.continue();
  });
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "模拟支付（演示）" }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByRole("button", { name: "重试模拟支付（演示）" }).click();
  await expect(page.getByText("每日建议摄入", { exact: true })).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[1]).toBe(keys[0]);
  await expect(page.getByText(/1450/)).toBeVisible();
  await expect(page.getByText("体重预测曲线", { exact: true })).toBeVisible();
  await expect(page.getByRole("slider")).toHaveAttribute("aria-valuenow", "17");
  await page.reload();
  await expect(page.getByText(/1450/)).toBeVisible();

  // 模拟权益到期后服务端重新下发同一份预览。
  await page.route("**/result", (route) => route.fulfill({ json: locked }));
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.getByRole("button", { name: "解锁完整计划" })).toBeVisible();
  await expect(page.getByRole("slider")).toHaveCount(0);
  await expect(page.getByText(/1450/)).toHaveCount(0);

  await press("重新测评");
  await expect(dialog).toContainText("新测评需要重新模拟支付");
  await press("取消");
  expect(await page.evaluate(() => localStorage.getItem("sessionId"))).toBeTruthy();
  await press("重新测评");
  await press("确认重新测评");
  await expect(page.getByRole("button", { name: "开始测评" })).toBeVisible();
  expect(await page.evaluate(() => localStorage.getItem("sessionId"))).toBeNull();
});

test("服务端已写入但响应丢失，按原序号重试，保留后续作答", async ({ page }) => {
  const sent: number[] = [];
  await page.route("**/answers", async (route) => {
    sent.push(patchAnswersSchema.parse(route.request().postDataJSON()).clientSeq);
    if (sent.length === 1) {
      const saved = await route.fetch();
      expect(patchResponseSchema.parse(await saved.json()).applied).toEqual(["sex"]);
      return route.abort("failed");
    }
    return route.continue();
  });
  await page.goto("/");
  const press = (name: string) => page.getByRole("button", { name }).press("Enter");
  await press("开始测评");
  expect(await page.evaluate(() => localStorage.getItem("sessionId"))).toBeNull();
  await press("女性");
  await expect(page.getByRole("main").getByRole("alert")).toContainText("性别未保存");
  await press("减重");
  const replay = page.waitForResponse("**/answers");
  await press("重试保存");
  expect(patchResponseSchema.parse(await (await replay).json()).ignored).toEqual(["sex"]);
  await expect(page.getByText("正在保存…")).toBeHidden();
  expect(sent).toEqual([1, 1, 2]);
  await page.reload();
  await expect(page.getByRole("heading", { name: /多久运动/ })).toBeVisible();
});
