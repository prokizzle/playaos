import { describe, expect, it } from "vitest";

import {
  EMAIL_BASE_DEFAULTS,
  type EmailBlok,
  type EmailTemplateContent,
  emailTemplateSlug,
  interpolateTemplateContent,
  interpolateVariables,
  resolveEmailBaseContent,
  resolveEmailTemplateContent,
} from "./email-content";

// ---------------------------------------------------------------------------
// resolveEmailBaseContent
// ---------------------------------------------------------------------------

describe("resolveEmailBaseContent", () => {
  it("returns defaults when blok is null", () => {
    expect(resolveEmailBaseContent(null)).toEqual(EMAIL_BASE_DEFAULTS);
  });

  it("returns defaults when blok is undefined", () => {
    expect(resolveEmailBaseContent(undefined)).toEqual(EMAIL_BASE_DEFAULTS);
  });

  it("extracts fields from blok, falling back to defaults for missing fields", () => {
    const blok: EmailBlok = {
      _uid: "1",
      component: "email_base",
      logo_text: "Custom Logo",
      footer_text: "", // empty → fallback
      contact_email: "custom@example.com",
    };

    const result = resolveEmailBaseContent(blok);
    expect(result.logoText).toBe("Custom Logo");
    expect(result.footerText).toBe(EMAIL_BASE_DEFAULTS.footerText); // fallback
    expect(result.contactEmail).toBe("custom@example.com");
    expect(result.footerUrl).toBe(EMAIL_BASE_DEFAULTS.footerUrl); // missing → fallback
  });

  it("trims whitespace from text fields", () => {
    const blok: EmailBlok = {
      _uid: "1",
      component: "email_base",
      logo_text: "  Padded Logo  ",
    };

    expect(resolveEmailBaseContent(blok).logoText).toBe("Padded Logo");
  });

  it("extracts logoImage from Storyblok asset object", () => {
    const blok: EmailBlok = {
      _uid: "1",
      component: "email_base",
      logo_image: { filename: "https://a.storyblok.com/f/logo.png", alt: "Logo" },
    };

    expect(resolveEmailBaseContent(blok).logoImage).toBe("https://a.storyblok.com/f/logo.png");
  });

  it("returns empty string for logoImage when asset field is empty", () => {
    const blok: EmailBlok = {
      _uid: "1",
      component: "email_base",
      logo_image: "",
    };

    expect(resolveEmailBaseContent(blok).logoImage).toBe("");
  });

  it("returns empty string for logoImage when asset field is missing", () => {
    const blok: EmailBlok = {
      _uid: "1",
      component: "email_base",
    };

    expect(resolveEmailBaseContent(blok).logoImage).toBe("");
  });
});

// ---------------------------------------------------------------------------
// resolveEmailTemplateContent
// ---------------------------------------------------------------------------

describe("resolveEmailTemplateContent", () => {
  it("returns empty strings when blok is null and no defaults provided", () => {
    const result = resolveEmailTemplateContent(null);
    expect(result.subject).toBe("");
    expect(result.heading).toBe("");
    expect(result.body).toBe("");
    expect(result.ctaText).toBe("");
  });

  it("uses provided defaults when blok is null", () => {
    const defaults: Partial<EmailTemplateContent> = {
      subject: "Default Subject",
      heading: "Default Heading",
      body: "Default body text",
    };

    const result = resolveEmailTemplateContent(null, defaults);
    expect(result.subject).toBe("Default Subject");
    expect(result.heading).toBe("Default Heading");
    expect(result.body).toBe("Default body text");
  });

  it("extracts fields from blok, falling back to defaults for missing fields", () => {
    const blok: EmailBlok = {
      _uid: "1",
      component: "email_template",
      subject: "CMS Subject {{firstName}}",
      heading: "CMS Heading",
    };

    const defaults: Partial<EmailTemplateContent> = {
      subject: "Default Subject",
      heading: "Default Heading",
      body: "Default body",
      ctaText: "Click Me",
    };

    const result = resolveEmailTemplateContent(blok, defaults);
    expect(result.subject).toBe("CMS Subject {{firstName}}");
    expect(result.heading).toBe("CMS Heading");
    expect(result.body).toBe("<p>Default body</p>"); // missing from blok → default wrapped in <p> by blokRichText
    expect(result.ctaText).toBe("Click Me"); // missing from blok → default
  });

  it("converts richtext document to HTML for body field", () => {
    const blok: EmailBlok = {
      _uid: "1",
      component: "email_template",
      body: {
        type: "doc",
        content: [
          { type: "paragraph", content: [{ type: "text", text: "Paragraph one." }] },
          { type: "paragraph", content: [{ type: "text", text: "Paragraph two." }] },
        ],
      },
    };

    const result = resolveEmailTemplateContent(blok);
    expect(result.body).toContain("Paragraph one.");
    expect(result.body).toContain("Paragraph two.");
    expect(result.body).toContain("<p>");
  });

  it("wraps legacy plain string body in <p> tag", () => {
    const blok: EmailBlok = {
      _uid: "1",
      component: "email_template",
      body: "Plain text body",
    };

    const result = resolveEmailTemplateContent(blok);
    expect(result.body).toBe("<p>Plain text body</p>");
  });
});

// ---------------------------------------------------------------------------
// interpolateVariables
// ---------------------------------------------------------------------------

describe("interpolateVariables", () => {
  it("replaces known variables", () => {
    expect(interpolateVariables("Hi {{firstName}}!", { firstName: "Alice" })).toBe("Hi Alice!");
  });

  it("replaces multiple variables", () => {
    const result = interpolateVariables("{{firstName}} owes {{amount}}", {
      firstName: "Bob",
      amount: "$150.00",
    });
    expect(result).toBe("Bob owes $150.00");
  });

  it("replaces numeric variables", () => {
    expect(interpolateVariables("Amount: {{amount}}", { amount: 150 })).toBe("Amount: 150");
  });

  it("leaves unresolved placeholders as-is", () => {
    expect(interpolateVariables("Hi {{unknown}}!", { firstName: "Alice" })).toBe("Hi {{unknown}}!");
  });

  it("handles empty vars map", () => {
    expect(interpolateVariables("Hi {{firstName}}!", {})).toBe("Hi {{firstName}}!");
  });

  it("handles text with no placeholders", () => {
    expect(interpolateVariables("No placeholders here", { firstName: "Alice" })).toBe("No placeholders here");
  });

  it("replaces same variable multiple times", () => {
    expect(interpolateVariables("{{name}} is {{name}}", { name: "Alice" })).toBe("Alice is Alice");
  });
});

// ---------------------------------------------------------------------------
// interpolateTemplateContent
// ---------------------------------------------------------------------------

describe("interpolateTemplateContent", () => {
  it("interpolates all string fields", () => {
    const content: EmailTemplateContent = {
      subject: "Payment reminder for {{firstName}}",
      previewText: "{{firstName}}, you owe {{amount}}",
      heading: "Payment Reminder",
      body: "Hi {{firstName}},\n\nYou owe {{amount}}.",
      ctaText: "Pay Now",
      ctaUrl: "{{paymentUrl}}",
      signOff: "See you on the playa!",
      signOffName: "The Team",
    };

    const vars = { firstName: "Alice", amount: "$150.00", paymentUrl: "https://example.com/pay" };
    const result = interpolateTemplateContent(content, vars);

    expect(result.subject).toBe("Payment reminder for Alice");
    expect(result.previewText).toBe("Alice, you owe $150.00");
    expect(result.body).toBe("Hi Alice,\n\nYou owe $150.00.");
    expect(result.ctaUrl).toBe("https://example.com/pay");
  });

  it("does not mutate the original", () => {
    const content: EmailTemplateContent = {
      subject: "{{firstName}}",
      previewText: "",
      heading: "",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };

    const result = interpolateTemplateContent(content, { firstName: "Alice" });
    expect(result.subject).toBe("Alice");
    expect(content.subject).toBe("{{firstName}}"); // original unchanged
  });
});

// ---------------------------------------------------------------------------
// emailTemplateSlug
// ---------------------------------------------------------------------------

describe("emailTemplateSlug", () => {
  it("converts underscores to hyphens", () => {
    expect(emailTemplateSlug("application_received")).toBe("emails/application-received");
  });

  it("handles single-word template IDs", () => {
    expect(emailTemplateSlug("broadcast")).toBe("emails/broadcast");
  });

  it("handles multiple underscores", () => {
    expect(emailTemplateSlug("interview_confirmation_candidate")).toBe("emails/interview-confirmation-candidate");
  });
});
