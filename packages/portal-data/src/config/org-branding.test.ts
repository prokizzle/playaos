import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockFindFirst } = vi.hoisted(() => ({ mockFindFirst: vi.fn() }));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: { query: { organizations: { findFirst: (...a: unknown[]) => mockFindFirst(...a) } } },
}));
vi.mock("@playa-os/db/schema", () => ({ organizations: { id: "organizations.id" } }));

import { getEmailBaseDefaults } from "../email/email-content";
import { applicationStatusDefaults, applicationStatusSubject } from "../email/templates/application-status";
import { getOrgBranding, getOrgName } from "./org-branding";

/**
 * Guards the fix for PLA-1048.
 *
 * `getCampBranding()` reads `NEXT_PUBLIC_CAMP_NAME` and falls back to the literal `"Camp"`.
 * `apps/portal` is one deployment serving every `{slug}.playaos.app`, so a process-level env
 * var is necessarily one value for all tenants. That variable is unset in production, so every
 * email header, footer and subject rendered `"Camp"` while `organizations.name` held the real
 * name.
 */

const PLACEHOLDER = "Camp";

beforeEach(() => {
  vi.clearAllMocks();
  // Deliberately unset, matching production. If branding ever falls back to env, these tests
  // see the placeholder rather than accidentally passing on a locally-set value.
  delete process.env.NEXT_PUBLIC_CAMP_NAME;
});

describe("getOrgBranding", () => {
  it("returns the org's own name from the row", async () => {
    mockFindFirst.mockResolvedValue({ name: "BRC Pickleball Club", contactEmail: "hi@brc.example" });
    await expect(getOrgBranding("org-1")).resolves.toEqual({
      name: "BRC Pickleball Club",
      contactEmail: "hi@brc.example",
    });
  });

  it("normalizes a null contact email", async () => {
    // The one prod org has contact_email NULL; callers must get null, not undefined.
    mockFindFirst.mockResolvedValue({ name: "BRC Pickleball Club", contactEmail: null });
    await expect(getOrgBranding("org-1")).resolves.toEqual({ name: "BRC Pickleball Club", contactEmail: null });
  });

  it("gives two different orgs two different names", async () => {
    // The cross-tenant case. It cannot occur in prod today — there is exactly one org — but it
    // is one signup away, and it is the whole reason branding cannot live in env.
    mockFindFirst.mockResolvedValueOnce({ name: "BRC Pickleball Club", contactEmail: null });
    mockFindFirst.mockResolvedValueOnce({ name: "Camp Mustache", contactEmail: null });

    const [a, b] = [await getOrgName("org-1"), await getOrgName("org-2")];
    expect(a).toBe("BRC Pickleball Club");
    expect(b).toBe("Camp Mustache");
    expect(a).not.toBe(b);
  });

  it("falls back to env only when the row is missing entirely", async () => {
    // A deleted or bogus orgId. `organizations.name` is NOT NULL, so a found row always has a
    // real name — this path should never be reached by a normal lookup.
    mockFindFirst.mockResolvedValue(undefined);
    await expect(getOrgName("nope")).resolves.toBe(PLACEHOLDER);
  });

  it("does not query when no orgId is supplied", async () => {
    await expect(getOrgName(undefined)).resolves.toBe(PLACEHOLDER);
    expect(mockFindFirst).not.toHaveBeenCalled();
  });
});

describe("rendered email content", () => {
  it("brands the body defaults, not just the header and subject", () => {
    // The gap review caught: `getEmailSendProps` brands the header/footer via `baseContent`,
    // and the caller brands the subject — but `templateContent` is null (there is no live CMS),
    // so the BODY falls through to per-status defaults that name the camp separately. Fixing
    // the first two while missing this one leaves "Camp" in the copy the applicant reads.
    const withName = applicationStatusDefaults("approved", "BRC Pickleball Club");
    expect(withName.body).toContain("BRC Pickleball Club");
    expect(withName.body).not.toContain(PLACEHOLDER);
  });

  it("puts the org's name in the header and footer, not the placeholder", () => {
    // getEmailBaseDefaults feeds BaseTemplate, which every template renders through — so this
    // one call site is what made all 23 templates say "Camp".
    const base = getEmailBaseDefaults("BRC Pickleball Club");
    expect(base.logoText).toBe("BRC Pickleball Club");
    expect(base.footerText).toContain("BRC Pickleball Club");
    expect(base.logoText).not.toBe(PLACEHOLDER);
    expect(base.footerText).not.toContain(PLACEHOLDER);
  });

  it("still renders when no org name is supplied", () => {
    // Previews and seed scripts have no org; they must not crash.
    expect(getEmailBaseDefaults().logoText).toBe(PLACEHOLDER);
  });

  it.each(["invite_sent", "approved", "waitlisted", "rejected"] as const)(
    "builds the %s subject from the org's name",
    (status) => {
      const subject = applicationStatusSubject(status, "BRC Pickleball Club");
      expect(subject).toContain("BRC Pickleball Club");
      expect(subject).not.toContain(PLACEHOLDER);
      // The transition path previously sent `subject: ""` believing the template filled it in.
      expect(subject.trim()).not.toBe("");
    },
  );
});
