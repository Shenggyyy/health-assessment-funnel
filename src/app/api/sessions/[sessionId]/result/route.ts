import { withErrorHandling } from "@/server/http/errors";
import { parseSessionId, type SessionContext } from "@/server/http/request";
import { getResult } from "@/server/services/assessment.service";

export const runtime = "nodejs";

export const GET = withErrorHandling(async (_request: Request, { params }: SessionContext) => {
  const now = new Date();
  const sessionId = parseSessionId(await params);
  return Response.json(await getResult(sessionId, now));
});
