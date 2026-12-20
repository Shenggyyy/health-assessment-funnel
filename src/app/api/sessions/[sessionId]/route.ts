import { withErrorHandling } from "@/server/http/errors";
import { parseSessionId, type SessionContext } from "@/server/http/request";
import { getSession } from "@/server/services/session.service";

export const runtime = "nodejs";

export const GET = withErrorHandling(async (_request: Request, { params }: SessionContext) => {
  const sessionId = parseSessionId(await params);
  return Response.json(await getSession(sessionId));
});
