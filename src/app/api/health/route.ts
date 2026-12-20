import { checkHealth } from "@/server/services/health.service";
import { healthSchema } from "@/shared/schemas/health";

export const dynamic = "force-dynamic";

export async function GET() {
  const body = healthSchema.parse(await checkHealth());
  // 503 让部署平台和外部拨测（只看状态码）也能发现数据库故障。
  return Response.json(body, {
    status: body.status === "ok" ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
