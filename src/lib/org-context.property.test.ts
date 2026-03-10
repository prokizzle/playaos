import fc from "fast-check";
import { describe, expect, it, vi } from "vitest";

// extractSubdomain is a pure function, but org-context.ts imports @/lib/drizzle at module load.
// Mock the DB to prevent connection errors during import.
vi.mock("@/lib/drizzle", () => ({
  db: {
    query: {
      organizations: {
        findFirst: vi.fn(),
      },
    },
  },
}));

import { extractSubdomain } from "./org-context";

// The full set of reserved subdomains defined in org-context.ts
const RESERVED_SUBDOMAINS = ["app", "www", "api", "studio", "status", "docs", "help", "admin"];

describe("extractSubdomain (property-based)", () => {
  it("reserved subdomains always return null", () => {
    for (const reserved of RESERVED_SUBDOMAINS) {
      expect(extractSubdomain(`${reserved}.playaos.app`)).toBeNull();
    }
  });

  it("valid slugs (non-reserved, alphanumeric) return the slug itself", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,20}[a-z0-9]$/), (slug) => {
        fc.pre(!RESERVED_SUBDOMAINS.includes(slug));
        const result = extractSubdomain(`${slug}.playaos.app`);
        expect(result).toBe(slug);
      }),
    );
  });

  it("port stripping: adding a port does not change the returned slug", () => {
    fc.assert(
      fc.property(
        fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,20}[a-z0-9]$/),
        fc.integer({ min: 1, max: 65535 }),
        (slug, port) => {
          fc.pre(!RESERVED_SUBDOMAINS.includes(slug));
          const withoutPort = extractSubdomain(`${slug}.playaos.app`);
          const withPort = extractSubdomain(`${slug}.playaos.app:${port}`);
          expect(withPort).toBe(withoutPort);
        },
      ),
    );
  });

  it("base domain always returns null", () => {
    expect(extractSubdomain("playaos.app")).toBeNull();
  });

  it("null return is stable: reserved subdomains with a port still return null", () => {
    fc.assert(
      fc.property(fc.constantFrom(...RESERVED_SUBDOMAINS), fc.integer({ min: 1, max: 65535 }), (reserved, port) => {
        expect(extractSubdomain(`${reserved}.playaos.app:${port}`)).toBeNull();
      }),
    );
  });

  it("return type is always null or a non-empty string (never empty string)", () => {
    fc.assert(
      fc.property(fc.stringMatching(/^[a-z0-9][a-z0-9-]{0,20}[a-z0-9]$/), (slug) => {
        const result = extractSubdomain(`${slug}.playaos.app`);
        expect(result === null || (typeof result === "string" && result.length > 0)).toBe(true);
      }),
    );
  });
});
