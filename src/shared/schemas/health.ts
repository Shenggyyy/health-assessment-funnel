import { z } from "zod";

// 数据库不可用时整体判定为不健康：status 与 db 一起变为 "error"，路由返回 503。
export const healthSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), db: z.literal("ok") }).strict(),
  z.object({ status: z.literal("error"), db: z.literal("error") }).strict(),
]);

export type HealthStatus = z.infer<typeof healthSchema>;
