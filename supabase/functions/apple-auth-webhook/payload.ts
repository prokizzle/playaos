/**
 * Extract the signed notification JWT from Apple's HTTP body.
 *
 * Apple's docs send `{"payload":"<JWT>"}` as `application/json`. Keep a
 * form-urlencoded fallback for local/manual tests that post `payload=…`.
 */
export async function readApplePayloadJwt(req: Request): Promise<string> {
  const contentType = (req.headers.get("content-type") ?? "").toLowerCase();

  if (contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")) {
    const formData = await req.formData();
    const payload = formData.get("payload");
    if (typeof payload === "string" && payload.length > 0) return payload;
    throw new Error("Missing payload in request body");
  }

  const body = (await req.json()) as { payload?: unknown };
  if (typeof body.payload === "string" && body.payload.length > 0) return body.payload;
  throw new Error("Missing payload in request body");
}
