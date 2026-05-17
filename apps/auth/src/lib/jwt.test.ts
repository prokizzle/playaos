// @vitest-environment node

import { exportJWK, exportPKCS8, generateKeyPair } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";

const ISSUER = "https://auth.playaos.app";
const KID = "test-kid";

let jwk: object;

beforeAll(async () => {
  const kp = await generateKeyPair("ES256", { extractable: true });
  const pem = await exportPKCS8(kp.privateKey);
  jwk = { ...(await exportJWK(kp.publicKey)), kid: KID, alg: "ES256", use: "sig" };

  process.env.AUTH_JWT_PRIVATE_KEY = pem;
  process.env.AUTH_JWT_KID = KID;
  process.env.AUTH_JWT_ISSUER = ISSUER;

  // The verifier fetches JWKS via global fetch — stub it.
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify({ keys: [jwk] }), { status: 200 })),
  );
});

describe("issuePlayaOSToken", () => {
  it("issues a token verifyPlayaOSToken accepts (round-trip)", async () => {
    const { issuePlayaOSToken } = await import("./jwt");
    const { verifyPlayaOSToken } = await import("@playa-os/auth");

    const jwt = await issuePlayaOSToken({
      profileId: "p-1",
      orgId: "o-1",
      role: "member",
      ttlSeconds: 900,
    });

    const verified = await verifyPlayaOSToken(jwt, { expectedAud: "o-1" });
    expect(verified.ok).toBe(true);
    if (verified.ok) {
      expect(verified.claims.sub).toBe("p-1");
      expect(verified.claims.org).toBe("o-1");
      expect(verified.claims.role).toBe("member");
      expect(verified.claims.scope).toBe("embed");
    }
  });

  it("respects ttlSeconds in exp", async () => {
    const { issuePlayaOSToken } = await import("./jwt");

    const jwt = await issuePlayaOSToken({
      profileId: "p-1",
      orgId: "o-1",
      role: "member",
      ttlSeconds: 300,
    });
    const [, body] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(claims.exp - claims.iat).toBe(300);
  });

  it("includes scope=embed and aud=orgId", async () => {
    const { issuePlayaOSToken } = await import("./jwt");

    const jwt = await issuePlayaOSToken({
      profileId: "p-1",
      orgId: "o-99",
      role: "admin",
      ttlSeconds: 900,
    });
    const [, body] = jwt.split(".");
    const claims = JSON.parse(Buffer.from(body, "base64url").toString());
    expect(claims.scope).toBe("embed");
    expect(claims.aud).toBe("o-99");
    expect(claims.role).toBe("admin");
  });

  it("throws when AUTH_JWT_PRIVATE_KEY is missing", async () => {
    const oldPem = process.env.AUTH_JWT_PRIVATE_KEY;
    delete process.env.AUTH_JWT_PRIVATE_KEY;

    try {
      const { issuePlayaOSToken } = await import("./jwt");
      await expect(issuePlayaOSToken({ profileId: "p", orgId: "o", role: "member", ttlSeconds: 900 })).rejects.toThrow(
        /AUTH_JWT_PRIVATE_KEY is required/,
      );
    } finally {
      if (oldPem !== undefined) process.env.AUTH_JWT_PRIVATE_KEY = oldPem;
    }
  });

  it("rejects ttlSeconds outside (0, 900]", async () => {
    const { issuePlayaOSToken } = await import("./jwt");
    await expect(issuePlayaOSToken({ profileId: "p", orgId: "o", role: "member", ttlSeconds: 0 })).rejects.toThrow(
      /ttlSeconds must be in/,
    );
    await expect(issuePlayaOSToken({ profileId: "p", orgId: "o", role: "member", ttlSeconds: 1000 })).rejects.toThrow(
      /ttlSeconds must be in/,
    );
  });
});
