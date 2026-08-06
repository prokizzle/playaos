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
    // The bare placeholder as a standalone word — "the operator of this Service"
    // is fine, and so is any real configured name.
    expect(container.textContent).not.toMatch(/\bCamp\b/);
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
    expect(screen.getByRole("link", { name: /contact us through our support page/i })).toBeInTheDocument();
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
    expect(container.textContent).toMatch(/PlayaOS, operated by Feeling Mindful Labs LLC/);
  });
});

describe("privacy CCPA section", () => {
  it("describes deactivation rather than promising erasure the code does not perform", () => {
    const { container } = render(<PrivacyPage />);
    const text = container.textContent ?? "";
    // `deactivateGlobalAccount` sets status:'inactive' and deletes nothing, so the
    // page must not claim a verifiable request deletes Personal Information outright.
    expect(text).toMatch(/deactivates it immediately/i);
    expect(text).not.toMatch(/to close your account and delete Personal Information/i);
  });
});
