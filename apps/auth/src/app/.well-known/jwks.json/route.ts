// Reads AUTH_JWT_PUBLIC_JWK at request time so env-var hot-swaps land
// without redeploying. The 5-minute Cache-Control matches the verifier's
// in-memory cache window.
export const dynamic = "force-dynamic";

/** Private / semi-private JWK members that must never appear in /.well-known/jwks.json. */
const PRIVATE_JWK_FIELDS = ["d", "dp", "dq", "qi", "k", "oth", "p", "q"] as const;

function sanitizeAdvertisedJwk(jwk: unknown): Record<string, unknown> | null {
  if (typeof jwk !== "object" || jwk === null || Array.isArray(jwk)) {
    return null;
  }
  const out: Record<string, unknown> = { ...(jwk as Record<string, unknown>) };
  for (const k of PRIVATE_JWK_FIELDS) {
    delete out[k];
  }
  return out;
}

export async function GET() {
  const jwk = process.env.AUTH_JWT_PUBLIC_JWK;
  if (!jwk) {
    return new Response(JSON.stringify({ error: "JWKS not configured" }), {
      status: 500,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(jwk);
  } catch {
    return new Response(JSON.stringify({ error: "JWKS malformed" }), {
      status: 500,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  }

  const publicOnly = sanitizeAdvertisedJwk(parsed);
  if (!publicOnly) {
    return new Response(JSON.stringify({ error: "JWKS malformed" }), {
      status: 500,
      headers: {
        "content-type": "application/json",
        "cache-control": "no-store",
      },
    });
  }

  return new Response(JSON.stringify({ keys: [publicOnly] }), {
    status: 200,
    headers: {
      "content-type": "application/json",
      "cache-control": "public, max-age=300, must-revalidate",
    },
  });
}
