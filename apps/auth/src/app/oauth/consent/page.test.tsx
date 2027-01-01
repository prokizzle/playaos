// @vitest-environment jsdom

import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The consent screen is the only human-facing gate in the OAuth flow (PLA-961 / ADR-055): whatever
 * it renders is what a member reads before handing an external client access to their account.
 *
 * `redirect()` is mocked to THROW, matching Next's real implementation. That is load-bearing
 * rather than incidental — the page calls it mid-function and then keeps referencing `data`, so a
 * non-throwing stub would let execution continue past the redirect and hide the bug where an
 * unauthenticated visitor still reaches the render path.
 */

const mocks = vi.hoisted(() => ({
  getUser: vi.fn(),
  getAuthorizationDetails: vi.fn(),
  getGlobalAccountById: vi.fn(),
  getOAuthClientOrgName: vi.fn(),
  redirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
}));

vi.mock("next/navigation", () => ({ redirect: mocks.redirect }));

vi.mock("@playa-os/db", () => ({
  getGlobalAccountById: mocks.getGlobalAccountById,
  getOAuthClientOrgName: mocks.getOAuthClientOrgName,
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: vi.fn().mockResolvedValue({
    auth: {
      getUser: mocks.getUser,
      oauth: { getAuthorizationDetails: mocks.getAuthorizationDetails },
    },
  }),
}));

const { default: OAuthConsentPage } = await import("./page");

const DETAILS = {
  authorization_id: "auth-1",
  scope: "openid profile email",
  redirect_uri: "https://chatgpt.com/connector/callback",
  client: { id: "sb-client-1", name: "ChatGPT" },
};

const ACTIVE_ACCOUNT = {
  id: "user-1",
  email: "member@example.com",
  firstName: null,
  lastName: null,
  status: "active",
};

/** The page is an async server component: await it, then render the element it returns. */
async function renderWith(searchParams: { authorization_id?: string }) {
  return render(await OAuthConsentPage({ searchParams: Promise.resolve(searchParams) }));
}

const renderPage = () => renderWith({ authorization_id: "auth-1" });

/** Awaiting the page must reject with the redirect Next would have thrown. */
async function expectRedirectTo(url: string) {
  await expect(renderPage()).rejects.toThrow(`NEXT_REDIRECT:${url}`);
}

beforeEach(() => {
  mocks.getUser.mockReset();
  mocks.getAuthorizationDetails.mockReset();
  mocks.getGlobalAccountById.mockReset();
  mocks.getOAuthClientOrgName.mockReset().mockResolvedValue(null);
  mocks.redirect.mockClear();
  mocks.getUser.mockResolvedValue({ data: { user: { id: "user-1", email: "member@example.com" } } });
  mocks.getAuthorizationDetails.mockResolvedValue({ data: DETAILS, error: null });
  mocks.getGlobalAccountById.mockResolvedValue(ACTIVE_ACCOUNT);
});

describe("OAuth consent page", () => {
  it("names the client and lists the scopes in plain language", async () => {
    await renderPage();

    expect(screen.getByRole("heading", { name: /authorize chatgpt/i })).toBeTruthy();
    // Raw scope tokens ("openid") mean nothing to a member; the labels are the actual consent.
    expect(screen.getByText(/confirm your identity/i)).toBeTruthy();
    expect(screen.getByText(/read your basic profile/i)).toBeTruthy();
    expect(screen.getByText(/read your email address/i)).toBeTruthy();
  });

  it("shows where the grant sends the user, and who is granting it", async () => {
    await renderPage();

    const body = document.body.textContent ?? "";
    // Both are anti-phishing signals: a member on the wrong account, or a redirect to a host they
    // do not recognise, can only notice if we show them.
    expect(body).toContain("member@example.com");
    expect(body).toContain("https://chatgpt.com/connector/callback");
  });

  it("warns that an unverified client can act with the member's camp-admin role (MCP-01)", async () => {
    await renderPage();

    const body = document.body.textContent ?? "";
    expect(body).toMatch(/unverified/i);
    // The scopes list only says identity/profile/email, but the token also reaches the camp
    // admin tools, so the screen must say so in plain words.
    expect(body).toMatch(/camp roster/i);
    expect(body).toMatch(/approve members/i);
  });

  it("names the camp instead of warning when the client is registered to one", async () => {
    mocks.getOAuthClientOrgName.mockResolvedValue("Example Camp");

    await renderPage();

    expect(mocks.getOAuthClientOrgName).toHaveBeenCalledWith("sb-client-1");
    expect(screen.getByRole("heading", { name: "Sign in to Example Camp" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    const body = document.body.textContent ?? "";
    expect(body).not.toMatch(/unverified/i);
    // Camp admins can register clients themselves, so the reach and the destination must still show.
    expect(body).toMatch(/camp roster/i);
    expect(body).toMatch(/approve members/i);
    expect(screen.getAllByText("chatgpt.com", { selector: "strong" }).length).toBeGreaterThan(0);
  });

  it("shows the redirect host prominently, not just in the footer (MCP-01)", async () => {
    await renderPage();

    const host = screen.getByText("chatgpt.com", { selector: "strong" });
    expect(host).toBeTruthy();
  });

  it("falls back to the raw token for a scope it has no label for", async () => {
    mocks.getAuthorizationDetails.mockResolvedValue({
      data: { ...DETAILS, scope: "openid camp:manage" },
      error: null,
    });

    await renderPage();

    // Silently dropping an unknown scope would understate what is being granted.
    expect(screen.getByText(/camp:manage/)).toBeTruthy();
  });

  it("posts the authorization id with both decisions", async () => {
    const { container } = await renderPage();

    const form = container.querySelector("form");
    expect(form?.getAttribute("action")).toBe("/api/oauth/decision");
    expect(form?.getAttribute("method")?.toLowerCase()).toBe("post");
    expect(container.querySelector('input[name="authorization_id"]')?.getAttribute("value")).toBe("auth-1");

    const decisions = [...container.querySelectorAll("button[name='decision']")].map((b) => b.getAttribute("value"));
    // Deny must be reachable — a consent screen with only an Approve button is not consent.
    expect(decisions).toEqual(["deny", "approve"]);
  });

  it("bounces an unauthenticated visitor to login and back to this exact request", async () => {
    mocks.getUser.mockResolvedValue({ data: { user: null } });

    await expectRedirectTo(`/login?return_to=${encodeURIComponent("/oauth/consent?authorization_id=auth-1")}`);
    // Resolving the request for a signed-out visitor would leak the client name and scopes.
    expect(mocks.getAuthorizationDetails).not.toHaveBeenCalled();
  });

  it("bounces an inactive global account to login without loading authorization details", async () => {
    mocks.getGlobalAccountById.mockResolvedValue({ ...ACTIVE_ACCOUNT, status: "inactive" });

    await expectRedirectTo(`/login?return_to=${encodeURIComponent("/oauth/consent?authorization_id=auth-1")}`);
    expect(mocks.getAuthorizationDetails).not.toHaveBeenCalled();
  });

  it("sends the user straight back to the client when consent was already granted", async () => {
    // Supabase omits authorization_id and returns only a redirect_url on a prior grant.
    mocks.getAuthorizationDetails.mockResolvedValue({
      data: { redirect_url: "https://chatgpt.com/connector/callback?code=abc123" },
      error: null,
    });

    await expectRedirectTo("https://chatgpt.com/connector/callback?code=abc123");
  });

  it("refuses a request with no authorization id without calling Supabase", async () => {
    await renderWith({});

    expect(screen.getByRole("heading", { name: /invalid request/i })).toBeTruthy();
    expect(mocks.getAuthorizationDetails).not.toHaveBeenCalled();
    expect(document.querySelector("form")).toBeNull();
  });

  it.each([
    ["an error", { data: null, error: { message: "Authorization request expired" } }, /expired/i],
    ["no data", { data: null, error: null }, /no longer valid/i],
  ])("shows a failure state and no approve button when Supabase returns %s", async (_case, result, expected) => {
    mocks.getAuthorizationDetails.mockResolvedValue(result);

    await renderPage();

    expect(screen.getByRole("heading", { name: /authorization failed/i })).toBeTruthy();
    expect(screen.getByText(expected)).toBeTruthy();
    // The critical half: nothing approvable is rendered for a request we could not resolve.
    expect(document.querySelector("button[name='decision']")).toBeNull();
  });
});
