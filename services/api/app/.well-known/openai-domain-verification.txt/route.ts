/**
 * OpenAI domain-verification challenge for the ChatGPT app directory submission (PLA-1044).
 *
 * OpenAI issues a token in the platform console and then fetches it back from this path to
 * confirm we control `api.playaos.app`. Serving it from env rather than committing the literal
 * keeps a rotation a Vercel setting change plus a redeploy, not a code change and a PR — and
 * keeps a submission-specific secret-ish value out of git history.
 *
 * Returns 404 when unset. A 200 with an empty or placeholder body would tell OpenAI the path
 * exists and the token is wrong, which is a harder failure to read than the path being absent.
 */
export const dynamic = "force-dynamic";

export function GET(): Response {
  const token = process.env.OPENAI_DOMAIN_VERIFICATION_TOKEN?.trim();

  if (!token) {
    return new Response("Not found", {
      status: 404,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  }

  return new Response(token, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      // The verifier may fetch at any time and re-fetch after a rotation; a cached stale token
      // would fail verification with no visible cause.
      "Cache-Control": "no-store",
    },
  });
}
