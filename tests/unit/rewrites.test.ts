import { expect, it } from "vitest";
import nextConfig from "../../next.config";

it("rewrites /pay to the payment callback", async () => {
  expect(await nextConfig.rewrites()).toContainEqual({ source: "/pay", destination: "/api/pay" });
});
