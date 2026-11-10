import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";

import type { EmailTemplateContent } from "@/lib/storyblok/email-content";

import { OnboardingReminderEmail } from "./onboarding-reminder";

describe("OnboardingReminderEmail — default (no CMS content)", () => {
  it("renders singular 'an onboarding step' copy when one pending item", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Sign waiver", description: "Sign the waiver" }]}
      />,
    );
    expect(html).toContain("an onboarding step");
    expect(html).not.toContain("a few onboarding items");
  });

  it("renders plural 'a few onboarding items' copy when multiple pending items", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={5}
        pendingItems={[
          { title: "Pay dues", description: "Pay your dues" },
          { title: "Sign waiver", description: "Sign the waiver" },
        ]}
      />,
    );
    expect(html).toContain("a few onboarding items");
  });

  it("omits action button when item has no actionUrl", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Manual task", description: "Talk to admin" }]}
      />,
    );
    expect(html).not.toContain("Complete Now");
  });

  it("renders default 'Complete Now' label when actionLabel missing", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[
          {
            title: "Pay dues",
            description: "Pay your dues",
            actionUrl: "https://pay.example.com",
          },
        ]}
      />,
    );
    expect(html).toContain("Complete Now");
  });

  it("renders custom actionLabel when provided", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[
          {
            title: "Pay dues",
            description: "Pay your dues",
            actionUrl: "https://pay.example.com",
            actionLabel: "Pay Now",
          },
        ]}
      />,
    );
    expect(html).toContain("Pay Now");
    expect(html).not.toContain("Complete Now");
  });
});

describe("OnboardingReminderEmail — CMS content path", () => {
  const baseContent: EmailTemplateContent = {
    subject: "Reminder",
    previewText: "Don't forget your tasks",
    heading: "Hello {{firstName}}",
    body: "",
    signOff: "",
    signOffName: "",
    ctaText: "",
    ctaUrl: "",
  };

  it("renders heading with interpolated firstName when content provided", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Pay dues", description: "Pay" }]}
        content={baseContent}
      />,
    );
    expect(html).toContain("Hello Waffle");
  });

  it("falls back to subject for previewText when previewText is empty", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Pay dues", description: "Pay" }]}
        content={{ ...baseContent, previewText: "" }}
      />,
    );
    // Empty previewText should fall back to the subject value in the preview banner
    expect(html).toContain(baseContent.subject);
  });

  it("renders CMS body when content.body present", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Pay dues", description: "Pay" }]}
        content={{ ...baseContent, body: "Some CMS body text for {{firstName}}" }}
      />,
    );
    expect(html).toContain("Some CMS body text for Waffle");
  });

  it("renders signOff and signOffName when both provided", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Pay dues", description: "Pay" }]}
        content={{
          ...baseContent,
          signOff: "Yours,",
          signOffName: "The Waffles Team",
        }}
      />,
    );
    expect(html).toContain("Yours,");
    expect(html).toContain("The Waffles Team");
  });

  it("renders signOff without signOffName when name missing", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Pay dues", description: "Pay" }]}
        content={{ ...baseContent, signOff: "Yours,", signOffName: "" }}
      />,
    );
    expect(html).toContain("Yours,");
  });

  it("omits signOff section entirely when content.signOff is null", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Pay dues", description: "Pay" }]}
        content={baseContent}
      />,
    );
    // No sign-off should appear
    expect(html).not.toContain("Yours,");
  });

  it("renders item action button in CMS path when actionUrl present", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[{ title: "Pay dues", description: "Pay", actionUrl: "https://pay.example.com" }]}
        content={baseContent}
      />,
    );
    expect(html).toContain("https://pay.example.com");
    expect(html).toContain("Complete Now");
  });

  it("renders custom actionLabel in CMS path", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[
          {
            title: "Pay dues",
            description: "Pay",
            actionUrl: "https://pay.example.com",
            actionLabel: "Pay Now",
          },
        ]}
        content={baseContent}
      />,
    );
    expect(html).toContain("Pay Now");
  });

  it("interpolates hasMultipleItems variable for multiple items in CMS body", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={3}
        pendingItems={[
          { title: "A", description: "A" },
          { title: "B", description: "B" },
        ]}
        content={{ ...baseContent, body: "multiple={{hasMultipleItems}}" }}
      />,
    );
    expect(html).toContain("multiple=true");
  });
});
