import { pingDatabase } from "@/server/repositories/health.repository";
import type { HealthStatus } from "@/shared/schemas/health";

export async function checkHealth(): Promise<HealthStatus> {
  try {
    await pingDatabase();
    return { status: "ok", db: "ok" };
  } catch (error) {
    // 细节只写进服务端日志（部署排障要看），不返回给客户端。
    console.error("Health check: database ping failed", error);
    return { status: "error", db: "error" };
  }
}
