import { withErrorHandling } from "@/server/http/errors";
import { parseJsonBody } from "@/server/http/request";
import { pay } from "@/server/services/payment.service";
import { paySchema } from "@/shared/schemas/requests";

export const runtime = "nodejs";

export const POST = withErrorHandling(async (request: Request) => {
  const now = new Date();
  const body = await parseJsonBody(request, paySchema);
  return Response.json(await pay(body, now));
});
