import { afterEach, describe, expect, it } from "vitest";

import { GET } from "./route";

describe("GET /.well-known/jwks.json", () => {
  const originalJwk = process.env.AUTH_JWT_PUBLIC_JWK;

  afterEach(() => {
    if (originalJwk !== undefined) {
      process.env.AUTH_JWT_PUBLIC_JWK = originalJwk;
    } else {
      delete process.env.AUTH_JWT_PUBLIC_JWK;
    }
  });
  it("returns the public JWKS with the configured kid", async () => {
    process.env.AUTH_JWT_PUBLIC_JWK = JSON.stringify({
      kty: "EC",
      crv: "P-256",
      x: "AAA",
      y: "BBB",
      kid: "test-kid",
      alg: "ES256",
      use: "sig",
    });
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.keys).toHaveLength(1);
    expect(body.keys[0].kid).toBe("test-kid");
    expect(body.keys[0].alg).toBe("ES256");
    expect(body.keys[0].use).toBe("sig");
  });

  it("strips private-key JWK members from the advertised key", async () => {
    process.env.AUTH_JWT_PUBLIC_JWK = JSON.stringify({
      kty: "EC",
      crv: "P-256",
      x: "AAA",
      y: "BBB",
      kid: "test-kid",
      d: "must-not-leak",
      alg: "ES256",
      use: "sig",
    });
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.keys[0]).not.toHaveProperty("d");
    expect(body.keys[0].kid).toBe("test-kid");
  });

  it("strips symmetric (oct) secret `k` from the advertised key", async () => {
    process.env.AUTH_JWT_PUBLIC_JWK = JSON.stringify({
      kty: "oct",
      kid: "sym-kid",
      k: "must-not-leak-shared-secret",
      alg: "HS256",
      use: "sig",
    });
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.keys[0]).not.toHaveProperty("k");
    expect(body.keys[0].kid).toBe("sym-kid");
  });

  it("sets a long Cache-Control header", async () => {
    process.env.AUTH_JWT_PUBLIC_JWK = JSON.stringify({
      kty: "EC",
      crv: "P-256",
      x: "A",
      y: "B",
      kid: "k",
      alg: "ES256",
      use: "sig",
    });
    const res = await GET();
    expect(res.headers.get("cache-control")).toMatch(/max-age=\d+/);
  });

  it("returns 500 when JWKS is not configured", async () => {
    process.env.AUTH_JWT_PUBLIC_JWK = "";
    const res = await GET();
    expect(res.status).toBe(500);
    // afterEach (line 8) handles env restoration.
  });

  it("returns 500 when JWKS env is malformed", async () => {
    process.env.AUTH_JWT_PUBLIC_JWK = "not-json{";
    const res = await GET();
    expect(res.status).toBe(500);
    const body = await res.json();
    expect(body.error).toBe("JWKS malformed");
  });
});
