/**
 * Guards for the two public legal pages (PLA-1040).
 *
 * These shipped to production rendering `Camp ("we," "our," or "us")`, a
 * `mailto:info@example.com` on a domain we do not own, and two links to
 * `/delete-account`, which 404s. All three came from unset branding env falling
 * back to placeholders that read as real content on a legal document.
 *
 * The point of these tests is that an unconfigured deploy produces *generic*
 * text, never a plausible-looking falsehood — so they run with the branding env
 * deliberately unset, which is the failing case, not the happy one.
 */
import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import PrivacyPage from "./privacy/page";
import TermsPage from "./terms/page";

const BRANDING_ENV = ["NEXT_PUBLIC_CAMP_NAME", "NEXT_PUBLIC_ORG_NAME", "NEXT_PUBLIC_CAMP_SHORT_NAME", "CONTACT_EMAIL"];

const saved: Record<string, string | undefined> = {};

beforeEach(() => {
  for (const key of BRANDING_ENV) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of BRANDING_ENV) {
    if (saved[key] === undefined) delete process.env[key];
    else process.env[key] = saved[key];
  }
});

const PAGES = [
  { name: "privacy", Page: PrivacyPage },
  { name: "terms", Page: TermsPage },
] as const;

describe.each(PAGES)("/$name with branding env unset", ({ Page }) => {
  it("never renders the placeholder contact address", () => {
    const { container } = render(<Page />);
    expect(container.textContent).not.toContain("example.com");
    expect(container.querySelector('a[href*="example.com"]')).toBeNull();
  });

  it("never names a publisher that does not exist", () => {
    const { container } = render(<Page />);
    // Targets the placeholder in its publisher position specifically — `getCampBranding()`
    // used to render `Camp ("we," "our," or "us")` and `Camp • Burning Man`. A bare /\bCamp\b/
    // would now flag legitimate prose ("Camp participation", "Camp records"), since these
    // documents are about camps.
    expect(container.textContent).not.toMatch(/\bCamp\s*\(&quot;|\bCamp\s*\("we/);
    expect(container.textContent).not.toContain("Camp • Burning Man");
  });

  it("links only to routes that exist", () => {
    const { container } = render(<Page />);
    const internal = [...container.querySelectorAll("a[href^='/']")].map((a) => a.getAttribute("href"));
    // /delete-account has never existed and returns 404 in production.
    expect(internal).not.toContain("/delete-account");
    for (const href of internal) expect(href).toMatch(/^\/(support|privacy|terms)$/);
  });

  it("still offers a way to reach us", () => {
    render(<Page />);
    // With CONTACT_EMAIL unset the pages must still route somewhere real rather than
    // rendering a mailto: to a domain we do not own.
    // queryAllByRole, not getAllByRole: the getter THROWS when nothing matches, so a genuine
    // regression would surface as an exception before the assertion ran, reporting "unable to
    // find role" rather than the thing being tested.
    expect(screen.queryAllByRole("link", { name: /support page/i }).length).toBeGreaterThan(0);
  });

  it("reads grammatically with the generic fallback substituted in", () => {
    const { container } = render(<Page />);
    const text = container.textContent ?? "";
    // The fallback already starts with "the", so any surrounding copy that also
    // supplies an article renders "the the operator of this Service". Caught in
    // review on the terms page; the same trap exists anywhere the name is used.
    expect(text).not.toMatch(/\b(the|a|an)\s+the operator of this Service/i);
    expect(text).not.toMatch(/\bthe\s+the\b/i);
  });
});

describe.each(PAGES)("/$name names the operating company", ({ Page }) => {
  it("names the legal entity as the counterparty", () => {
    // These pages are served from the apex playaos.app, which has no tenant context — it is
    // not {slug}.playaos.app. So the data controller is the operating company, not a camp.
    const { container } = render(<Page />);
    expect(container.textContent).toContain("Feeling Mindful Labs LLC");
  });

  it("ignores camp branding env entirely", () => {
    // The regression this replaces: the pages used to read NEXT_PUBLIC_CAMP_NAME, so a camp
    // name could appear as the publisher of the company's own privacy policy. Setting both
    // vars must now change nothing (PLA-1049).
    process.env.NEXT_PUBLIC_CAMP_NAME = "Some Other Camp";
    process.env.NEXT_PUBLIC_ORG_NAME = "Some Other Entity";
    const { container } = render(<Page />);
    expect(container.textContent).toContain("Feeling Mindful Labs LLC");
    expect(container.textContent).not.toContain("Some Other Camp");
    expect(container.textContent).not.toContain("Some Other Entity");
  });

  it("distinguishes the product from the company that operates it", () => {
    const { container } = render(<Page />);
    // Either phrasing states it; privacy leads with the company, terms defines the term.
    expect(container.textContent).toMatch(
      /PlayaOS, operated by Feeling Mindful Labs LLC|Feeling Mindful Labs LLC[^.]*operates PlayaOS/,
    );
  });
});

describe("privacy CCPA section", () => {
  it("describes deactivation rather than promising erasure the code does not perform", () => {
    const { container } = render(<PrivacyPage />);
    const text = container.textContent ?? "";
    // `deactivateGlobalAccount` sets status:'inactive' and deletes nothing, so the
    // page must not claim a verifiable request deletes Personal Information outright.
    expect(text).toMatch(/deactivates the account immediately/i);
    expect(text).not.toMatch(/to close your account and delete Personal Information/i);
  });
});

/**
 * OpenAI's plugin guidelines set an explicit minimum for a submitted plugin's privacy policy:
 *
 *   "Plugin submissions must include a clear, published privacy policy explaining, at minimum,
 *    the categories of personal data collected, the purposes of use, the categories of
 *    recipients, data retention timelines, and any controls offered to your users."
 *   — https://developers.openai.com/plugins/app-guidelines
 *
 * All four listing URLs are REQUIRED for MCP-backed plugins (optional only for skills-only),
 * so /privacy and /terms are load-bearing for the submission, not decoration.
 */
describe("privacy policy meets OpenAI's stated minimum", () => {
  const text = () => (render(<PrivacyPage />).container.textContent ?? "").replace(/\s+/g, " ");

  it("states categories of personal data collected", () => {
    const t = text();
    for (const field of ["email address", "phone number", "date of birth", "Emergency contact"]) {
      expect(t, `missing data category: ${field}`).toContain(field);
    }
  });

  it("states the purposes of use", () => {
    expect(text()).toMatch(/Why we use it/i);
  });

  it("states categories of recipients", () => {
    const t = text();
    expect(t).toMatch(/Who receives it/i);
    for (const kind of ["hosting providers", "Email delivery providers", "Payment processors"]) {
      expect(t, `missing recipient category: ${kind}`).toContain(kind);
    }
  });

  it("states retention timelines as actual durations", () => {
    const t = text();
    // "as long as necessary" was the old wording and satisfies nothing — OpenAI asks for
    // timelines, so these must be numbers.
    expect(t).toMatch(/24 months/);
    expect(t).toMatch(/7 years/);
    expect(t).toMatch(/90 days/);
  });

  it("states the controls offered to users", () => {
    const t = text();
    expect(t).toMatch(/Your choices/i);
    expect(t).toMatch(/Close your account/i);
  });

  it("discloses every user-related field the MCP tools return", () => {
    // The enumerated rejection reason is "Your plugin returns user-related data types that are
    // not disclosed in your privacy policy." These are exactly the fields `shapeMember()` in
    // packages/mcp/src/tools/camp-read.ts returns to the model.
    const t = text();
    for (const field of ["name", "email address", "role", "membership status", "playa name", "year joined"]) {
      expect(t, `MCP-returned field not disclosed: ${field}`).toContain(field);
    }
  });

  it("warns that an organiser exposes other members' data", () => {
    // A camp admin using the connector sends third-party personal data, not just their own.
    expect(text()).toMatch(/other members['’] names and email addresses/i);
  });

  it("does not claim the AI provider is our processor", () => {
    // OpenAI's App Developer Terms §2.3: the parties are "separate and independent
    // controllers"; neither processes personal data on behalf of the other. Describing them
    // as our sub-processor would contradict the terms we are agreeing to.
    const t = text();
    expect(t).toMatch(/independent controller/i);
    expect(t).not.toMatch(/(?:our|a) sub-?processor[^.]*(?:OpenAI|AI provider)/i);
  });

  it("makes no advertising or data-broker claim", () => {
    // The inherited boilerplate granted permission to share personal data with "advertisers,
    // contest sponsors, promotional and marketing partners" — false, and self-contradicted by
    // the CCPA no-sale line 80 lines below it.
    const t = text();
    expect(t).not.toMatch(/advertisers, contest sponsors/i);
    expect(t).toMatch(/do not sell your personal information/i);
  });

  it("does not imply card data reaches our systems", () => {
    const t = text();
    expect(t).not.toMatch(/encrypted into our Payment gateway providers database/i);
    expect(t).toMatch(/never reach our systems|never through us/i);
  });
});

describe("terms name a real forum", () => {
  it("states a governing law and venue with no placeholder", () => {
    const t = (render(<TermsPage />).container.textContent ?? "").replace(/\s+/g, " ");
    expect(t).toMatch(/governed by the laws of the State of Texas/i);
    expect(t).toMatch(/courts located in Texas/i);
    // The constant shipped as "[STATE OF FORMATION]" while the entity's state was unknown.
    // A contract naming a bracketed placeholder as its forum is unenforceable and obviously
    // unreviewed; fail loudly rather than let one reach production.
    expect(t).not.toMatch(/\[|\bTODO\b|STATE OF FORMATION/);
  });

  it("no longer promises arbitration", () => {
    // The inherited clause named no provider, rules, seat, fee allocation or class waiver,
    // and was never ratified. Removed in favour of courts (PLA-1051).
    const t = render(<TermsPage />).container.textContent ?? "";
    expect(t).not.toMatch(/arbitration/i);
  });
});
