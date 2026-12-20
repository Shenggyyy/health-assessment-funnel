import { withErrorHandling } from "@/server/http/errors";
import { parseJsonBody, parseSessionId, type SessionContext } from "@/server/http/request";
import { saveAnswers } from "@/server/services/session.service";
import { patchAnswersSchema } from "@/shared/schemas/requests";

export const runtime = "nodejs";

export const PATCH = withErrorHandling(async (request: Request, { params }: SessionContext) => {
  const sessionId = parseSessionId(await params);
  const patch = await parseJsonBody(request, patchAnswersSchema);
  return Response.json(await saveAnswers(sessionId, patch));
});
