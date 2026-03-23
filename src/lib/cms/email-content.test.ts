import { describe, expect, it, vi } from "vitest";

import type { EmailPreviewId } from "@/lib/email/preview-metadata";

import {
  EMAIL_BASE_DEFAULTS,
  type EmailTemplateContent,
  emailTemplateSlug,
  fetchEmailBaseContent,
  fetchEmailTemplateContent,
  fetchEmailTemplateDraft,
  getEmailBaseDefaults,
  getEmailSendProps,
  interpolateTemplateContent,
  interpolateVariables,
} from "./email-content";

const TEMPLATE_ID: EmailPreviewId = "application_received";
const TEMPLATE_ID_2: EmailPreviewId = "broadcast";

vi.mock("@/config/camp", () => ({
  getCampBranding: vi.fn().mockReturnValue({
    name: "TestCamp",
    siteUrl: "https://testcamp.com",
    appUrl: "https://app.testcamp.com",
    contactEmail: "info@testcamp.com",
  }),
}));

describe("getEmailBaseDefaults", () => {
  it("returns EmailBaseContent populated from camp branding", () => {
    const defaults = getEmailBaseDefaults();
    expect(defaults.logoText).toBe("TestCamp");
    expect(defaults.footerText).toBe("TestCamp \u2022 Burning Man");
    expect(defaults.footerUrl).toBe("https://testcamp.com");
    expect(defaults.footerUrlText).toBe("testcamp.com");
    expect(defaults.contactEmail).toBe("info@testcamp.com");
    expect(defaults.logoImage).toBe("");
    expect(defaults.noreplyText).toContain("info@testcamp.com");
  });

  it("falls back to appUrl when siteUrl is empty", async () => {
    const { getCampBranding } = await import("@/config/camp");
    vi.mocked(getCampBranding).mockReturnValueOnce({
      name: "TestCamp",
      siteUrl: "",
      appUrl: "https://app.testcamp.com",
      contactEmail: "info@testcamp.com",
    } as ReturnType<typeof getCampBranding>);

    const defaults = getEmailBaseDefaults();
    expect(defaults.footerUrl).toBe("https://app.testcamp.com");
    expect(defaults.footerUrlText).toBe("");
  });

  it("returns empty footerUrlText when siteUrl is an invalid URL", async () => {
    const { getCampBranding } = await import("@/config/camp");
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

describe("EMAIL_BASE_DEFAULTS", () => {
  it("exports the deprecated constant with expected static values", () => {
    expect(EMAIL_BASE_DEFAULTS.logoText).toBe("Camp");
    expect(EMAIL_BASE_DEFAULTS.contactEmail).toBe("info@example.com");
    expect(EMAIL_BASE_DEFAULTS.footerUrl).toBe("");
    expect(EMAIL_BASE_DEFAULTS.footerUrlText).toBe("");
    expect(EMAIL_BASE_DEFAULTS.logoImage).toBe("");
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

describe("interpolateTemplateContent", () => {
  const template: EmailTemplateContent = {
    subject: "Hello {{name}}",
    previewText: "Preview for {{name}}",
    heading: "Heading {{name}}",
    body: "Body {{name}}",
    ctaText: "Click {{action}}",
    ctaUrl: "https://example.com/{{path}}",
    signOff: "Bye {{name}}",
    signOffName: "{{sender}}",
  };

  it("interpolates all 8 string fields", () => {
    const vars = { name: "Alice", action: "here", path: "welcome", sender: "Team" };
    const result = interpolateTemplateContent(template, vars);
    expect(result.subject).toBe("Hello Alice");
    expect(result.previewText).toBe("Preview for Alice");
    expect(result.heading).toBe("Heading Alice");
    expect(result.body).toBe("Body Alice");
    expect(result.ctaText).toBe("Click here");
    expect(result.ctaUrl).toBe("https://example.com/welcome");
    expect(result.signOff).toBe("Bye Alice");
    expect(result.signOffName).toBe("Team");
  });

  it("preserves unknown placeholders in all fields", () => {
    const result = interpolateTemplateContent(template, {});
    expect(result.subject).toBe("Hello {{name}}");
    expect(result.signOffName).toBe("{{sender}}");
  });

  it("returns a new object, not the original", () => {
    const result = interpolateTemplateContent(template, { name: "X" });
    expect(result).not.toBe(template);
  });
});

describe("emailTemplateSlug", () => {
  it("prefixes with emails/ and replaces underscores with hyphens", () => {
    // application_received → emails/application-received
    expect(emailTemplateSlug("application_received")).toBe("emails/application-received");
  });

  it("handles a template id with no underscores", () => {
    // broadcast has no underscores
    expect(emailTemplateSlug("broadcast")).toBe("emails/broadcast");
  });

  it("replaces multiple underscores", () => {
    // shift_assignment_notification has multiple underscores
    expect(emailTemplateSlug("shift_assignment_notification")).toBe("emails/shift-assignment-notification");
  });
});

describe("fetchEmailBaseContent", () => {
  it("returns a spread of getEmailBaseDefaults", async () => {
    const result = await fetchEmailBaseContent();
    const defaults = getEmailBaseDefaults();
    expect(result).toEqual(defaults);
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

describe("fetchEmailTemplateContent", () => {
  it("returns null regardless of templateId", async () => {
    const result = await fetchEmailTemplateContent(TEMPLATE_ID);
    expect(result).toBeNull();
  });

  it("returns null regardless of version", async () => {
    expect(await fetchEmailTemplateContent(TEMPLATE_ID_2, "draft")).toBeNull();
    expect(await fetchEmailTemplateContent(TEMPLATE_ID_2, "published")).toBeNull();
  });

  it("returns null even when defaults are provided", async () => {
    const result = await fetchEmailTemplateContent(TEMPLATE_ID_2, "published", { subject: "Override" });
    expect(result).toBeNull();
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

  it("uses defaultSubject when templateContent is null", async () => {
    const result = await getEmailSendProps(TEMPLATE_ID, {}, { defaultSubject: "Default Subject" });
    expect(result.subject).toBe("Default Subject");
  });

  it("returns null templateContent (no CMS)", async () => {
    const result = await getEmailSendProps(TEMPLATE_ID, {}, { defaultSubject: "Sub" });
    expect(result.templateContent).toBeNull();
  });

  it("passes defaultSubject through as-is (no interpolation by getEmailSendProps)", async () => {
    // defaultSubject is used as-is; interpolation on it is not performed by getEmailSendProps
    const result = await getEmailSendProps(TEMPLATE_ID_2, { name: "Alice" }, { defaultSubject: "Hi {{name}}" });
    expect(result.subject).toBe("Hi {{name}}");
  });
});
