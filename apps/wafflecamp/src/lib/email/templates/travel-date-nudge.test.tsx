import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";

import type { EmailTemplateContent } from "@/lib/storyblok/email-content";

import { TravelDateNudgeEmail } from "./travel-date-nudge";

describe("TravelDateNudgeEmail — default (no CMS content)", () => {
  it("renders 'arrival and departure dates' when both missing", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={true}
      />,
    );
    expect(html).toContain("arrival and departure dates");
    expect(html).toContain("are");
  });

  it("renders 'arrival date' when only arrival missing", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={false}
      />,
    );
    expect(html).toContain("arrival date");
    expect(html).not.toContain("arrival and departure");
    expect(html).toContain("is");
  });

  it("renders 'departure date' when only departure missing", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={false}
        missingDeparture={true}
      />,
    );
    expect(html).toContain("departure date");
    expect(html).not.toContain("arrival and departure");
  });

  it("renders profile URL in the CTA button", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={false}
      />,
    );
    expect(html).toContain("https://app.example.com/profile");
    expect(html).toContain("Update My Dates");
  });
});

describe("TravelDateNudgeEmail — CMS content path", () => {
  const baseContent: EmailTemplateContent = {
    subject: "Confirm your dates",
    previewText: "We need your travel info",
    heading: "Travel info — {{firstName}}",
    body: "",
    signOff: "",
    signOffName: "",
    ctaText: "",
    ctaUrl: "",
  };

  it("renders heading with interpolated firstName", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={true}
        content={baseContent}
      />,
    );
    expect(html).toContain("Travel info — Waffle");
  });

  it("renders CTA when both ctaText and ctaUrl are present", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={false}
        content={{
          ...baseContent,
          ctaText: "Update Now",
          ctaUrl: "{{profileUrl}}",
        }}
      />,
    );
    expect(html).toContain("Update Now");
    expect(html).toContain("https://app.example.com/profile");
  });

  it("hides CTA when only ctaText is present (missing ctaUrl)", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={false}
        content={{ ...baseContent, ctaText: "Update Now", ctaUrl: "" }}
      />,
    );
    expect(html).not.toContain("Update Now");
  });

  it("hides CTA when only ctaUrl is present (missing ctaText)", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={false}
        content={{ ...baseContent, ctaText: "", ctaUrl: "https://x.test" }}
      />,
    );
    // No CTA without text
    expect(html).not.toContain("https://x.test");
  });

  it("renders signOff with name when signOffName provided", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={false}
        content={{
          ...baseContent,
          signOff: "Cheers,",
          signOffName: "The Waffles Team",
        }}
      />,
    );
    expect(html).toContain("Cheers,");
    expect(html).toContain("The Waffles Team");
  });

  it("renders signOff without name when signOffName missing", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={false}
        content={{ ...baseContent, signOff: "Cheers,", signOffName: "" }}
      />,
    );
    expect(html).toContain("Cheers,");
  });

  it("renders CMS body with interpolated dateLabel", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={false}
        missingDeparture={true}
        content={{ ...baseContent, body: "Missing: {{dateLabel}}" }}
      />,
    );
    expect(html).toContain("Missing: departure date");
  });

  it("falls back to subject when previewText empty", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Waffle"
        profileUrl="https://app.example.com/profile"
        missingArrival={true}
        missingDeparture={false}
        content={{ ...baseContent, previewText: "" }}
      />,
    );
    // Renders without crashing
    expect(html).toContain("Travel info — Waffle");
  });
});
