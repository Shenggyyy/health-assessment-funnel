import { withErrorHandling } from "@/server/http/errors";
import { parseJsonBody, parseSessionId, type SessionContext } from "@/server/http/request";
import { submitAssessment } from "@/server/services/assessment.service";
import { createSessionSchema } from "@/shared/schemas/session";

export const runtime = "nodejs";

export const POST = withErrorHandling(async (request: Request, { params }: SessionContext) => {
  const now = new Date();
  const sessionId = parseSessionId(await params);
  await parseJsonBody(request, createSessionSchema, { allowEmpty: true });
  const { created, result } = await submitAssessment(sessionId, now);
  return Response.json(result, { status: created ? 201 : 200 });
});
