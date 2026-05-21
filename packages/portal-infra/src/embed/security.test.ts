import { describe, expect, it } from "vitest";

import { EMBED_API_CORS_HEADERS, EMBED_CSP, embedApiHeaders, embedPageHeaders } from "./security";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

describe("EMBED_CSP", () => {
  it("sets default-src to none — deny-all baseline", () => {
    expect(EMBED_CSP).toContain("default-src 'none'");
  });

  it("allows scripts from self, unsafe-inline (App Router hydration), and payment providers", () => {
    // 'unsafe-inline' is required for Next.js App Router inline bootstrap scripts.
    // A nonce-based CSP would remove this need but requires middleware changes.
    expect(EMBED_CSP).toContain("script-src 'self' 'unsafe-inline'");
    expect(EMBED_CSP).toContain("https://js.stripe.com");
    expect(EMBED_CSP).toContain("https://widgets.givebutter.com");
  });

  it("allows frames from js.stripe.com and widgets.givebutter.com", () => {
    expect(EMBED_CSP).toContain("frame-src https://js.stripe.com https://widgets.givebutter.com");
  });

  it("allows connections only to self and api.stripe.com", () => {
    expect(EMBED_CSP).toContain("connect-src 'self' https://api.stripe.com");
  });

  it("allows style-src self and unsafe-inline (Next.js CSS + shadow DOM inline styles)", () => {
    expect(EMBED_CSP).toContain("style-src 'self' 'unsafe-inline'");
  });

  it("does NOT allow connect-src to arbitrary origins (no wildcard)", () => {
    // Wildcard connect-src would allow the embed to exfiltrate card timing data.
    const connectMatch = EMBED_CSP.match(/connect-src ([^;]+)/);
    const connectValue = connectMatch?.[1] ?? "";
    expect(connectValue).not.toContain("*");
  });

  it("does NOT allow script-src unsafe-eval (allows unsafe-inline for App Router, not eval)", () => {
    const scriptMatch = EMBED_CSP.match(/script-src ([^;]+)/);
    const scriptValue = scriptMatch?.[1] ?? "";
    expect(scriptValue).not.toContain("'unsafe-eval'");
  });

  it("restricts form-action to self and Stripe (prevents payment data exfiltration)", () => {
    expect(EMBED_CSP).toContain("form-action 'self' https://js.stripe.com");
  });

  it("uses frame-ancestors * instead of X-Frame-Options (modern approach for embedding)", () => {
    // X-Frame-Options ALLOWALL is not a valid value — only DENY and SAMEORIGIN exist.
    // frame-ancestors * is the CSP Level 2 replacement.
    expect(EMBED_CSP).toContain("frame-ancestors *");
  });
});

describe("EMBED_CSP sync with next.config.mjs", () => {
  it("EMBED_CSP in security.ts matches the copy in next.config.mjs", () => {
    // next.config.mjs cannot import TypeScript, so the CSP string is duplicated.
    // This test catches drift between the two copies.
    const __dirname = dirname(fileURLToPath(import.meta.url));
    const configPath = resolve(__dirname, "../../../../next.config.mjs");
    const configSrc = readFileSync(configPath, "utf8");
    // The config defines EMBED_CSP as a concatenation — extract the final string
    // by checking for each directive that EMBED_CSP contains.
    const directives = EMBED_CSP.split(";")
      .map((d) => d.trim())
      .filter(Boolean);
    for (const directive of directives) {
      expect(configSrc).toContain(directive);
    }
  });
});

describe("EMBED_API_CORS_HEADERS", () => {
  it("sets CORS origin to * for public unauthenticated embed endpoints", () => {
    expect(EMBED_API_CORS_HEADERS["Access-Control-Allow-Origin"]).toBe("*");
  });

  it("includes X-Camp-Key in allowed headers", () => {
    expect(EMBED_API_CORS_HEADERS["Access-Control-Allow-Headers"]).toContain("X-Camp-Key");
  });

  it("sets Access-Control-Max-Age to 86400 (24h preflight cache)", () => {
    expect(EMBED_API_CORS_HEADERS["Access-Control-Max-Age"]).toBe("86400");
  });

  it("includes Authorization in allowed headers for embed JWT", () => {
    expect(EMBED_API_CORS_HEADERS["Access-Control-Allow-Headers"]).toContain("Authorization");
  });
});

describe("embedApiHeaders", () => {
  it("includes CORS origin header", () => {
    const h = embedApiHeaders();
    expect(h["Access-Control-Allow-Origin"]).toBe("*");
  });

  it("includes nosniff to prevent MIME type sniffing", () => {
    expect(embedApiHeaders()["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("includes Referrer-Policy to protect host-page URL from embed providers", () => {
    expect(embedApiHeaders()["Referrer-Policy"]).toBe("strict-origin-when-cross-origin");
  });
});

describe("embedPageHeaders", () => {
  it("sets the CSP header", () => {
    expect(embedPageHeaders()["Content-Security-Policy"]).toBe(EMBED_CSP);
  });

  it("does NOT set X-Frame-Options — ALLOWALL is not a valid value; framing is controlled by CSP frame-ancestors", () => {
    expect(embedPageHeaders()["X-Frame-Options"]).toBeUndefined();
  });

  it("includes nosniff", () => {
    expect(embedPageHeaders()["X-Content-Type-Options"]).toBe("nosniff");
  });
});
