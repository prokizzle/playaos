/** Retain the route without reviving a retired sender or replaying a one-off transfer. */
export function legacyFunctionPausedResponse(request: Request): Response {
  const headers = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Cache-Control": "no-store",
  };
  if (request.method === "OPTIONS") return new Response("ok", { headers });
  return new Response(
    JSON.stringify({ success: false, error: "This legacy service is paused.", code: "LEGACY_FUNCTION_PAUSED" }),
    { status: 503, headers: { ...headers, "Content-Type": "application/json", "Retry-After": "3600" } },
  );
}
