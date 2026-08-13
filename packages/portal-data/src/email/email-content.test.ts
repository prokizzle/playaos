import { BASE_DOMAIN } from "@playa-os/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  fetchEmailBaseContent,
  fetchEmailTemplateDraft,
  getEmailBaseDefaults,
  getEmailSendProps,
  interpolateVariables,
} from "./email-content";
import type { EmailPreviewId } from "./preview-metadata";

const TEMPLATE_ID: EmailPreviewId = "application_received";
const TEMPLATE_ID_2: EmailPreviewId = "broadcast";

beforeEach(() => {
  mockGetOrgBranding.mockResolvedValue({ name: "TestCamp", contactEmail: "info@testcamp.com" });
});

vi.mock("@playa-os/portal-data/config/camp", () => ({
  getCampBranding: vi.fn().mockReturnValue({
    name: "TestCamp",
    siteUrl: "https://testcamp.com",
    appUrl: "https://app.testcamp.com",
    contactEmail: "info@testcamp.com",
  }),
}));

const mockGetOrgBranding = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/portal-data/config/org-branding", () => ({
  getOrgBranding: (...a: unknown[]) => mockGetOrgBranding(...a),
}));

describe("getEmailBaseDefaults", () => {
  it("returns EmailBaseContent populated from camp branding", () => {
    const defaults = getEmailBaseDefaults();
    expect(defaults.logoText).toBe("TestCamp");
    expect(defaults.footerText).toBe("TestCamp • Burning Man");
    expect(defaults.footerUrl).toBe("https://testcamp.com");
    expect(defaults.footerUrlText).toBe("testcamp.com");
    expect(defaults.contactEmail).toBe("info@testcamp.com");
    expect(defaults.logoImage).toBe("");
    expect(defaults.noreplyText).toContain("info@testcamp.com");
  });

  it("falls back to the brand host (never the internal appUrl) when siteUrl is empty", async () => {
    const { getCampBranding } = await import("@playa-os/portal-data/config/camp");
    vi.mocked(getCampBranding).mockReturnValueOnce({
      name: "TestCamp",
      siteUrl: "",
      appUrl: "https://app.testcamp.com",
      contactEmail: "info@testcamp.com",
    } as ReturnType<typeof getCampBranding>);

    const defaults = getEmailBaseDefaults();
    // appUrl resolves to the internal VERCEL_URL when NEXT_PUBLIC_APP_URL is unset —
    // it must never leak into an email footer (PLA-825). Fall back to the brand host
    // (derived from BASE_DOMAIN, so this holds whether or not the env var is set).
    expect(defaults.footerUrl).toBe(`https://${BASE_DOMAIN}`);
    expect(defaults.footerUrl).not.toBe("https://app.testcamp.com");
    expect(defaults.footerUrlText).toBe(BASE_DOMAIN);
  });

  it("returns empty footerUrlText when siteUrl is an invalid URL", async () => {
    const { getCampBranding } = await import("@playa-os/portal-data/config/camp");
    vi.mocked(getCampBranding).mockReturnValueOnce({
      name: "TestCamp",
      siteUrl: "not-a-valid-url",
      appUrl: "https://app.testcamp.com",
      contactEmail: "info@testcamp.com",
    } as ReturnType<typeof getCampBranding>);

    const defaults = getEmailBaseDefaults();
    expect(defaults.footerUrlText).toBe("");
  });
});

describe("interpolateVariables", () => {
  it("replaces known placeholders", () => {
    expect(interpolateVariables("Hello {{name}}!", { name: "Alice" })).toBe("Hello Alice!");
  });

  it("leaves unknown placeholders unchanged", () => {
    expect(interpolateVariables("Hello {{unknown}}!", {})).toBe("Hello {{unknown}}!");
  });

  it("replaces multiple occurrences of the same placeholder", () => {
    expect(interpolateVariables("{{x}} and {{x}}", { x: "42" })).toBe("42 and 42");
  });

  it("handles numeric values", () => {
    expect(interpolateVariables("Count: {{count}}", { count: 7 })).toBe("Count: 7");
  });

  it("returns the original string when there are no placeholders", () => {
    expect(interpolateVariables("No placeholders here", { foo: "bar" })).toBe("No placeholders here");
  });

  it("replaces multiple different placeholders", () => {
    expect(interpolateVariables("{{greeting}}, {{name}}!", { greeting: "Hi", name: "Bob" })).toBe("Hi, Bob!");
  });
});

describe("fetchEmailBaseContent", () => {
  it("returns a spread of getEmailBaseDefaults when orgId is absent", async () => {
    const result = await fetchEmailBaseContent();
    const defaults = getEmailBaseDefaults();
    expect(result).toEqual(defaults);
    expect(mockGetOrgBranding).not.toHaveBeenCalled();
  });

  it("uses the org row name and contactEmail when orgId is provided (PLA-1048/1101)", async () => {
    mockGetOrgBranding.mockResolvedValueOnce({ name: "BRC Pickleball Club", contactEmail: "brc@example.com" });
    const result = await fetchEmailBaseContent("published", "org-1");
    expect(mockGetOrgBranding).toHaveBeenCalledWith("org-1");
    expect(result.logoText).toBe("BRC Pickleball Club");
    expect(result.footerText).toBe("BRC Pickleball Club • Burning Man");
    expect(result.logoText).not.toBe("TestCamp");
    expect(result.contactEmail).toBe("brc@example.com");
    expect(result.noreplyText).toContain("brc@example.com");
  });

  it("falls back to the env contactEmail when the org row has none set", async () => {
    mockGetOrgBranding.mockResolvedValueOnce({ name: "BRC Pickleball Club", contactEmail: null });
    const result = await fetchEmailBaseContent("published", "org-1");
    expect(result.contactEmail).toBe("info@testcamp.com");
  });

  it("accepts 'draft' version without error", async () => {
    await expect(fetchEmailBaseContent("draft")).resolves.toBeDefined();
  });

  it("accepts 'published' version without error", async () => {
    await expect(fetchEmailBaseContent("published")).resolves.toBeDefined();
  });

  it("returns a new object (spread), not the same reference", async () => {
    const a = await fetchEmailBaseContent();
    const b = await fetchEmailBaseContent();
    expect(a).not.toBe(b);
    expect(a).toEqual(b);
  });
});

describe("fetchEmailTemplateDraft", () => {
  it("returns null regardless of templateId", async () => {
    const result = await fetchEmailTemplateDraft(TEMPLATE_ID);
    expect(result).toBeNull();
  });

  it("returns null even when defaults are provided", async () => {
    const result = await fetchEmailTemplateDraft(TEMPLATE_ID_2, { heading: "Hi" });
    expect(result).toBeNull();
  });
});

describe("getEmailSendProps", () => {
  it("returns base content from camp branding", async () => {
    const result = await getEmailSendProps(TEMPLATE_ID, {}, { defaultSubject: "Fallback Subject" });
    expect(result.baseContent.logoText).toBe("TestCamp");
    expect(result.baseContent.contactEmail).toBe("info@testcamp.com");
  });

  it("uses defaultSubject as the subject (no template content available)", async () => {
    const result = await getEmailSendProps(TEMPLATE_ID, {}, { defaultSubject: "Default Subject" });
    expect(result.subject).toBe("Default Subject");
  });

  it("returns null templateContent (no CMS connected)", async () => {
    const result = await getEmailSendProps(TEMPLATE_ID, {}, { defaultSubject: "Sub" });
    expect(result.templateContent).toBeNull();
  });

  it("threads orgId through to org-scoped base content", async () => {
    mockGetOrgBranding.mockResolvedValueOnce({ name: "Camp Mustache", contactEmail: null });
    const result = await getEmailSendProps(TEMPLATE_ID, {}, { defaultSubject: "Hello", orgId: "org-2" });
    expect(mockGetOrgBranding).toHaveBeenCalledWith("org-2");
    expect(result.baseContent.logoText).toBe("Camp Mustache");
    // The footer is the other place the tenant name surfaces; logoText alone would pass while
    // the footer still read the env-based camp name (PLA-1048).
    expect(result.baseContent.footerText).toContain("Camp Mustache");
  });
});
