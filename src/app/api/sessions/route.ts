import { withErrorHandling } from "@/server/http/errors";
import { parseJsonBody } from "@/server/http/request";
import { createSession } from "@/server/services/session.service";
import { createSessionSchema } from "@/shared/schemas/session";

export const runtime = "nodejs";

export const POST = withErrorHandling(async (request: Request) => {
  await parseJsonBody(request, createSessionSchema, { allowEmpty: true });
  return Response.json(await createSession(), { status: 201 });
});
