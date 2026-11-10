import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";

import type { EmailTemplateContent } from "@/lib/storyblok/email-content";

import { InterviewCancellationEmail } from "./interview-cancellation";

const baseProps = {
  candidateName: "Waffle",
  wasAt: new Date("2026-09-15T18:00:00Z"),
  timezone: "America/Los_Angeles",
};

describe("InterviewCancellationEmail — default candidate path", () => {
  it("renders candidate-facing heading and cancellation message", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} />);
    expect(html).toContain("Interview Cancelled");
    expect(html).toMatch(/Hi.*Waffle/);
    expect(html).toContain("has been cancelled");
  });

  it("renders rebook link section when rebookUrl provided", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} rebookUrl="https://rebook.test/x" />);
    expect(html).toContain("Schedule New Interview");
    expect(html).toContain("https://rebook.test/x");
  });

  it("hides rebook section when rebookUrl missing", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} />);
    expect(html).not.toContain("Schedule New Interview");
  });

  it("includes 'reply to this email' line", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} />);
    expect(html).toContain("reply to this email");
  });
});

describe("InterviewCancellationEmail — interviewer copy default path", () => {
  it("renders interviewer-facing message", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} isInterviewerCopy={true} />);
    expect(html).toContain("Interview Cancelled");
    expect(html).toContain("Waffle");
    expect(html).toContain("time slot is now free");
  });

  it("does not render 'Hi {candidateName}' to the interviewer", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} isInterviewerCopy={true} />);
    expect(html).not.toContain("Hi Waffle,");
  });
});

describe("InterviewCancellationEmail — CMS content path", () => {
  const baseContent: EmailTemplateContent = {
    subject: "Interview cancelled",
    previewText: "Cancellation",
    heading: "Hi {{candidateName}}",
    body: "Your interview was cancelled",
    signOff: "",
    signOffName: "",
    ctaText: "",
    ctaUrl: "",
  };

  it("interpolates candidateName into CMS heading", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} content={baseContent} />);
    expect(html).toContain("Hi Waffle");
  });

  it("renders CTA when ctaText, ctaUrl, AND rebookUrl all present", async () => {
    const html = await render(
      <InterviewCancellationEmail
        {...baseProps}
        rebookUrl="https://rebook.test/x"
        content={{ ...baseContent, ctaText: "Reschedule", ctaUrl: "{{rebookUrl}}" }}
      />,
    );
    expect(html).toContain("Reschedule");
  });

  it("hides CTA when rebookUrl missing even if ctaText/ctaUrl set", async () => {
    const html = await render(
      <InterviewCancellationEmail
        {...baseProps}
        content={{ ...baseContent, ctaText: "Reschedule", ctaUrl: "{{rebookUrl}}" }}
      />,
    );
    expect(html).not.toContain("Reschedule");
  });

  it("hides CTA when ctaText missing", async () => {
    const html = await render(
      <InterviewCancellationEmail
        {...baseProps}
        rebookUrl="https://rebook.test/x"
        content={{ ...baseContent, ctaText: "", ctaUrl: "{{rebookUrl}}" }}
      />,
    );
    expect(html).not.toContain("Reschedule");
  });

  it("renders signOff with linebreak + signOffName when both provided", async () => {
    const html = await render(
      <InterviewCancellationEmail
        {...baseProps}
        content={{ ...baseContent, signOff: "Best,", signOffName: "Waffles Team" }}
      />,
    );
    expect(html).toContain("Best,");
    expect(html).toContain("Waffles Team");
  });

  it("renders signOff without name when signOffName empty", async () => {
    const html = await render(
      <InterviewCancellationEmail {...baseProps} content={{ ...baseContent, signOff: "Best,", signOffName: "" }} />,
    );
    expect(html).toContain("Best,");
  });

  it("hides signOff section when signOff is null", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} content={baseContent} />);
    expect(html).not.toContain("Best,");
  });
});
