// @vitest-environment node

import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { beforeAll, describe, expect, it, vi } from "vitest";

// vi.mock() MUST be at module top level — Vitest's static analysis hoists it above
// all imports. If we placed it inside beforeAll(), the verifyPlayaOSToken import below
// would have already bound to the REAL fetchJwks before the mock could intercept it.
vi.mock("./jwks-client", () => ({
  fetchJwks: vi.fn(),
}));

import { fetchJwks } from "./jwks-client";
import { verifyPlayaOSToken } from "./verify";

const ISSUER = "https://auth.playaos.app";
const AUD = "org-1";
const KID = "test-kid";

type JoseKey = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
let privateKey: JoseKey;
let publicJwk: object;

beforeAll(async () => {
  const kp = await generateKeyPair("ES256", { extractable: true });
  privateKey = kp.privateKey;
  publicJwk = { ...(await exportJWK(kp.publicKey)), kid: KID, alg: "ES256", use: "sig" };
  vi.mocked(fetchJwks).mockResolvedValue({ keys: [publicJwk] });
});

async function signToken(payload: object, opts: { exp?: number; alg?: string } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ scope: "embed", role: "member", ...payload })
    .setProtectedHeader({ alg: opts.alg ?? "ES256", kid: KID })
    .setIssuer(ISSUER)
    .setAudience(AUD)
    .setSubject("profile-1")
    .setIssuedAt(now)
    .setExpirationTime(opts.exp ?? now + 60)
    .sign(privateKey);
}

describe("verifyPlayaOSToken", () => {
  it("accepts a valid ES256 token with matching aud", async () => {
    const token = await signToken({ org: AUD });
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.claims.sub).toBe("profile-1");
      expect(r.claims.org).toBe(AUD);
      expect(r.claims.scope).toBe("embed");
    }
  });

  it("rejects a token whose aud does not match expectedAud", async () => {
    const token = await signToken({ org: AUD });
    const r = await verifyPlayaOSToken(token, { expectedAud: "org-OTHER" });
    expect(r).toEqual({ ok: false, reason: "wrong_aud" });
  });

  it("rejects an expired token", async () => {
    const token = await signToken({ org: AUD }, { exp: Math.floor(Date.now() / 1000) - 60 });
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects alg: none", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ sub: "x", aud: AUD, iss: ISSUER, exp: 9999999999 })).toString(
      "base64url",
    );
    const r = await verifyPlayaOSToken(`${header}.${payload}.`, { expectedAud: AUD });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("invalid_signature");
  });

  it("rejects a token signed with HS256 (algorithm-confusion guard)", async () => {
    const token = await new SignJWT({ org: AUD, scope: "embed", role: "member" })
      .setProtectedHeader({ alg: "HS256", kid: KID })
      .setIssuer(ISSUER)
      .setAudience(AUD)
      .setSubject("profile-1")
      .setIssuedAt()
      .setExpirationTime("1m")
      .sign(new TextEncoder().encode("attacker-secret"));
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toBe("invalid_signature");
  });

  it("rejects a token with wrong issuer", async () => {
    const token = await new SignJWT({ org: AUD, scope: "embed", role: "member" })
      .setProtectedHeader({ alg: "ES256", kid: KID })
      .setIssuer("https://attacker.example.com")
      .setAudience(AUD)
      .setSubject("profile-1")
      .setIssuedAt()
      .setExpirationTime("1m")
      .sign(privateKey);
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r).toEqual({ ok: false, reason: "wrong_iss" });
  });

  it("accepts any aud when _unsafe_skip_audience_check is true (still enforces sig/iss/exp)", async () => {
    const token = await signToken({ org: "some-other-org" });
    const r = await verifyPlayaOSToken(token, { _unsafe_skip_audience_check: true });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.claims.org).toBe("some-other-org");
    }
  });

  it("still rejects expired token when _unsafe_skip_audience_check is true", async () => {
    const token = await signToken({ org: AUD }, { exp: Math.floor(Date.now() / 1000) - 60 });
    const r = await verifyPlayaOSToken(token, { _unsafe_skip_audience_check: true });
    expect(r).toEqual({ ok: false, reason: "expired" });
  });

  it("rejects tokens whose exp - iat exceeds MAX_TTL_SECONDS (defense-in-depth)", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await new SignJWT({ org: AUD, scope: "embed", role: "member" })
      .setProtectedHeader({ alg: "ES256", kid: KID })
      .setIssuer(ISSUER)
      .setAudience(AUD)
      .setSubject("profile-1")
      .setIssuedAt(now)
      .setExpirationTime(now + 86400)
      .sign(privateKey);
    const r = await verifyPlayaOSToken(token, { expectedAud: AUD });
    expect(r).toEqual({ ok: false, reason: "ttl_exceeds_max" });
  });
});

// The type-system invariant on VerifyOptions (XOR via `never` props) is enforced at
// compile time — tsc rejects `{}`, `{ expectedAud: "x", _unsafe_skip_audience_check: true }`,
// and other invalid shapes. We deliberately do NOT add a runtime "type-system test" here
// because such a test would only assert on the JavaScript shape, not the TypeScript
// constraint; pnpm typecheck:all covers the actual invariant.
