import { render } from "react-email";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { EmailBaseContent } from "../email-content";
import { EMAIL_PREVIEW_TEMPLATES } from "../preview-config";
import { PaymentConfirmationEmail } from "./payment-confirmation";
import { TravelDateNudgeEmail } from "./travel-date-nudge";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

// A year no fixture uses, so any clock-derived year in the output is detectable.
const CLOCK_YEAR = 2031;
const EVENT_NAME = "Regional Burn";
// The shared base footer is per-camp copy (its env default still says "Burning Man" and is out of scope
// here), so pin a neutral one to assert on what these templates render themselves.
const BASE_CONTENT: EmailBaseContent = {
  logoImage: "",
  logoText: "Test Camp",
  footerText: "Test Camp",
  footerUrl: "https://camp.example.com",
  footerUrlText: "camp.example.com",
  noreplyText: "No reply.",
  contactEmail: "info@example.com",
};

function expectEventCopy(html: string) {
  expect(html).toContain(EVENT_NAME);
  expect(html).not.toContain("Burning Man");
  expect(html).not.toContain(String(CLOCK_YEAR));
}

describe("event-named email templates", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(`${CLOCK_YEAR}-08-20T12:00:00Z`));
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("payment confirmation (fully paid) names the event, not Burning Man or the clock year", async () => {
    const html = await render(
      <PaymentConfirmationEmail
        firstName="Jordan"
        amount={1495}
        isFullyPaid
        portalUrl="https://camp.example.com/member"
        eventName={EVENT_NAME}
        baseContent={BASE_CONTENT}
      />,
    );
    expectEventCopy(html);
    expect(html).toMatch(new RegExp(`for (<!-- -->)?${EVENT_NAME}(<!-- -->)?!`));
  });

  it("payment confirmation CMS content can interpolate {{eventName}}", async () => {
    const html = await render(
      <PaymentConfirmationEmail
        firstName="Jordan"
        amount={1495}
        isFullyPaid
        portalUrl="https://camp.example.com/member"
        eventName={EVENT_NAME}
        baseContent={BASE_CONTENT}
        content={{
          subject: "Roster",
          previewText: "On the roster for {{eventName}}",
          heading: "Welcome to {{eventName}}",
          body: "<p>See you at {{eventName}}</p>",
          ctaText: "",
          ctaUrl: "",
          signOff: "",
          signOffName: "",
        }}
      />,
    );
    expectEventCopy(html);
    expect(html).toContain(`Welcome to ${EVENT_NAME}`);
    expect(html).not.toContain("{{eventName}}");
  });

  it("travel date nudge preview names the event, not Burning Man or the clock year", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Jordan"
        profileUrl="https://camp.example.com/member/profile"
        missingArrival
        missingDeparture={false}
        eventName={EVENT_NAME}
        baseContent={BASE_CONTENT}
      />,
    );
    expectEventCopy(html);
    expect(html).toContain(`Please confirm your arrival date for ${EVENT_NAME}`);
  });

  it("travel date nudge CMS content can interpolate {{eventName}}", async () => {
    const html = await render(
      <TravelDateNudgeEmail
        firstName="Jordan"
        profileUrl="https://camp.example.com/member/profile"
        missingArrival
        missingDeparture
        eventName={EVENT_NAME}
        baseContent={BASE_CONTENT}
        content={{
          subject: "Dates",
          previewText: "Dates for {{eventName}}",
          heading: "Travel for {{eventName}}",
          body: "",
          ctaText: "",
          ctaUrl: "",
          signOff: "",
          signOffName: "",
        }}
      />,
    );
    expectEventCopy(html);
    expect(html).toContain(`Travel for ${EVENT_NAME}`);
  });

  it.each(["payment_confirmation_partial", "payment_confirmation_full", "travel_date_nudge"])(
    "preview %s renders without Burning Man or the clock year",
    async (id) => {
      const template = EMAIL_PREVIEW_TEMPLATES.find((t) => t.id === id);
      if (!template) throw new Error(`missing preview ${id}`);
      const html = await render(template.getElement({ baseContent: BASE_CONTENT }));
      expect(html).not.toContain("Burning Man");
      expect(html).not.toContain(String(CLOCK_YEAR));
    },
  );
});

describe("email templates never read the clock for a year", () => {
  const templatesDir = __dirname;
  const files = readdirSync(templatesDir).filter((f) => f.endsWith(".tsx") && !f.includes(".test."));

  it("scans at least the event-named templates", () => {
    expect(files).toEqual(expect.arrayContaining(["payment-confirmation.tsx", "travel-date-nudge.tsx"]));
  });

  it.each(files)("%s has no getFullYear() or bare new Date()", (file) => {
    const source = readFileSync(join(templatesDir, file), "utf8");
    expect(source).not.toMatch(/getFullYear\s*\(/);
    expect(source).not.toMatch(/new Date\(\s*\)/);
  });
});
