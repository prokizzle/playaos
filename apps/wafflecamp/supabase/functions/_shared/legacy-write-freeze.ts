/** Default-off ingress pause; callers must still drain work already in flight. */
export function legacyWriteFreezeResponse(
  enabled: string | undefined,
  headers: Record<string, string> = {},
): Response | null {
  if (enabled !== "true") return null;
  return new Response(
    JSON.stringify({
      success: false,
      error: "Legacy camp writes are temporarily paused for migration.",
      code: "LEGACY_WRITE_FREEZE",
    }),
    {
      status: 503,
      headers: {
        ...headers,
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "Retry-After": "3600",
      },
    },
  );
}
