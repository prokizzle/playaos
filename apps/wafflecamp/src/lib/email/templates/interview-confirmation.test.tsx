import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";

import type { EmailTemplateContent } from "@/lib/storyblok/email-content";

import { InterviewConfirmationEmail } from "./interview-confirmation";

const baseProps = {
  candidateName: "Waffle",
  interviewerName: "Rowan",
  startsAt: new Date("2026-09-15T18:00:00Z"),
  timezone: "America/Los_Angeles",
  duration: 30,
};

describe("InterviewConfirmationEmail — default candidate path", () => {
  it("renders candidate-facing heading and welcome", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} />);
    expect(html).toContain("Interview Confirmed");
    expect(html).toMatch(/Hi.*Waffle/);
    expect(html).toContain("Rowan");
  });

  it("renders meet link button when meetLink provided", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} meetLink="https://meet.test/abc" />);
    expect(html).toContain("Join Video Call");
    expect(html).toContain("https://meet.test/abc");
  });

  it("hides meet link button when meetLink missing", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} />);
    expect(html).not.toContain("Join Video Call");
  });

  it("renders timezone and duration", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} />);
    expect(html).toContain("America/Los_Angeles");
    expect(html).toMatch(/30.*minutes/);
  });
});

describe("InterviewConfirmationEmail — interviewer copy default path", () => {
  it("renders interviewer-facing heading", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} isInterviewerCopy={true} />);
    expect(html).toContain("New Interview Scheduled");
    expect(html).toMatch(/Hi.*Rowan/);
    expect(html).toContain("Waffle");
  });

  it("renders 'Join Google Meet' button when meetLink provided", async () => {
    const html = await render(
      <InterviewConfirmationEmail {...baseProps} isInterviewerCopy={true} meetLink="https://meet.test/abc" />,
    );
    expect(html).toContain("Join Google Meet");
  });

  it("hides Google Meet button when meetLink missing", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} isInterviewerCopy={true} />);
    expect(html).not.toContain("Join Google Meet");
  });

  it("renders interviewer reminder about reviewing applicant profile", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} isInterviewerCopy={true} />);
    expect(html).toContain("Review the applicant");
  });
});

describe("InterviewConfirmationEmail — CMS content path", () => {
  const baseContent: EmailTemplateContent = {
    subject: "Interview confirmed",
    previewText: "See you soon",
    heading: "Hi {{candidateName}}",
    body: "Confirmed at {{interviewDate}}",
    signOff: "",
    signOffName: "",
    ctaText: "",
    ctaUrl: "",
  };

  it("interpolates candidateName into CMS heading", async () => {
    const html = await render(
      <InterviewConfirmationEmail {...baseProps} content={baseContent} meetLink="https://meet.test/abc" />,
    );
    expect(html).toContain("Hi Waffle");
  });

  it("renders CTA when ctaText, ctaUrl, AND meetLink all present", async () => {
    const html = await render(
      <InterviewConfirmationEmail
        {...baseProps}
        meetLink="https://meet.test/abc"
        content={{ ...baseContent, ctaText: "Join Now", ctaUrl: "{{meetLink}}" }}
      />,
    );
    expect(html).toContain("Join Now");
  });

  it("hides CTA when meetLink missing even if ctaText/ctaUrl set", async () => {
    const html = await render(
      <InterviewConfirmationEmail
        {...baseProps}
        content={{ ...baseContent, ctaText: "Join Now", ctaUrl: "{{meetLink}}" }}
      />,
    );
    expect(html).not.toContain("Join Now");
  });

  it("hides CTA when ctaText missing", async () => {
    const html = await render(
      <InterviewConfirmationEmail
        {...baseProps}
        meetLink="https://meet.test/abc"
        content={{ ...baseContent, ctaText: "", ctaUrl: "{{meetLink}}" }}
      />,
    );
    // No CTA text rendered
    expect(html).not.toContain("Join Now");
  });

  it("renders signOff with linebreak + signOffName when both provided", async () => {
    const html = await render(
      <InterviewConfirmationEmail
        {...baseProps}
        content={{ ...baseContent, signOff: "Cheers,", signOffName: "Waffles Team" }}
      />,
    );
    expect(html).toContain("Cheers,");
    expect(html).toContain("Waffles Team");
  });

  it("renders signOff without name when signOffName empty", async () => {
    const html = await render(
      <InterviewConfirmationEmail {...baseProps} content={{ ...baseContent, signOff: "Cheers,", signOffName: "" }} />,
    );
    expect(html).toContain("Cheers,");
  });

  it("hides signOff section entirely when signOff is null", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} content={baseContent} />);
    expect(html).not.toContain("Cheers,");
  });
});
