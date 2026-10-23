import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRedirect,
  mockGetUser,
  mockProfileMaybeSingle,
  mockResolveAuthDestination,
  mockGetValidLoginRedirectFromQuery,
  mockGetValidRedirectUrl,
} = vi.hoisted(() => ({
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
  mockGetUser: vi.fn(),
  mockProfileMaybeSingle: vi.fn(),
  mockResolveAuthDestination: vi.fn(),
  mockGetValidLoginRedirectFromQuery: vi.fn().mockReturnValue(null),
  mockGetValidRedirectUrl: vi.fn().mockReturnValue(null),
}));

vi.mock("next/navigation", () => ({
  redirect: (url: string) => mockRedirect(url),
}));

vi.mock("next/headers", () => ({
  headers: vi.fn().mockResolvedValue({ get: () => null }),
}));

vi.mock("@/lib/auth/resolve-destination", () => ({
  resolveAuthDestination: (...args: unknown[]) => mockResolveAuthDestination(...args),
}));

vi.mock("@/lib/contracts/login-redirect", () => ({
  REDIRECT_QUERY_PARAM: "redirect",
  getValidLoginRedirectFromQuery: (...args: unknown[]) => mockGetValidLoginRedirectFromQuery(...args),
  getValidRedirectUrl: (...args: unknown[]) => mockGetValidRedirectUrl(...args),
}));

vi.mock("@/lib/storyblok/login", () => ({
  getLoginStory: vi.fn().mockResolvedValue(null),
  resolveLoginContent: vi.fn().mockReturnValue({}),
}));

vi.mock("./login-page-content", () => ({
  LoginPageContent: () => null,
}));

vi.mock("./playaos-login-content", () => ({
  PlayaosLoginContent: () => null,
}));

const backend = vi.hoisted(() => ({ value: "legacy" }));
vi.mock("@/lib/playaos/flag", () => ({ globalBackend: () => backend.value }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({
    auth: { getUser: mockGetUser },
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        eq: vi.fn(() => ({ maybeSingle: mockProfileMaybeSingle })),
      })),
    })),
  }),
}));

import type { ReactElement } from "react";

import LoginPage, { generateMetadata } from "./page";
import { PlayaosLoginContent } from "./playaos-login-content";

describe("LoginPage already-signed-in divert", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backend.value = "legacy";
    mockGetValidLoginRedirectFromQuery.mockReturnValue(null);
    mockGetValidRedirectUrl.mockReturnValue(null);
  });

  it("diverts an already-signed-in unregistered account to /auth/not-registered", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    mockProfileMaybeSingle.mockResolvedValue({ data: { role: "applicant", status: "registered" } });
    mockResolveAuthDestination.mockResolvedValue("/auth/not-registered");

    await expect(LoginPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/auth/not-registered");
    expect(mockResolveAuthDestination).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ userId: "u1", profile: expect.objectContaining({ role: "applicant" }) }),
    );
  });

  it("sends an already-signed-in member to their portal", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u2" } } });
    mockProfileMaybeSingle.mockResolvedValue({ data: { role: "member", status: "active" } });
    mockResolveAuthDestination.mockResolvedValue("/member/dashboard");

    await expect(LoginPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("REDIRECT:/member/dashboard");
  });

  it("honors a valid ?redirect= query before consulting the resolver", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u3" } } });
    mockGetValidLoginRedirectFromQuery.mockReturnValue("https://camp-list.example.com/x");

    await expect(
      LoginPage({ searchParams: Promise.resolve({ redirect: "https://camp-list.example.com/x" }) }),
    ).rejects.toThrow("REDIRECT:https://camp-list.example.com/x");
    expect(mockResolveAuthDestination).not.toHaveBeenCalled();
  });
});

describe("LoginPage under PLAYAOS_BACKEND=playaos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backend.value = "playaos";
  });

  it("renders the PlayaOS hand-off without a legacy session check", async () => {
    const page = (await LoginPage({ searchParams: Promise.resolve({}) })) as ReactElement<{ children: ReactElement }>;

    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(page.props.children.type).toBe(PlayaosLoginContent);
  });
});

describe("generateMetadata share previews", () => {
  it("serves descriptive OG metadata for a shared admin path", async () => {
    const metadata = await generateMetadata({ searchParams: Promise.resolve({ redirect: "/admin/members" }) });

    expect(metadata.title).toBe("Members");
    expect(metadata.description).toBe("Camp roster — manage members, roles, and contact details.");
    expect(metadata.openGraph).toMatchObject({
      title: "Members | Waffles & House Admin",
      url: "https://wafflecamp.com/admin/members",
      images: [expect.objectContaining({ url: "/api/og?path=%2Fadmin%2Fmembers" })],
    });
    expect(metadata.twitter).toMatchObject({ card: "summary_large_image" });
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });

  it("resolves dynamic admin routes, keying the image by the base route", async () => {
    const metadata = await generateMetadata({
      searchParams: Promise.resolve({ redirect: "/admin/applications/abc-123" }),
    });
    expect(metadata.title).toBe("Application Review");
    expect(metadata.openGraph).toMatchObject({
      url: "https://wafflecamp.com/admin/applications/abc-123",
      images: [expect.objectContaining({ url: "/api/og?path=%2Fadmin%2Fapplications" })],
    });
  });

  it("serves the generic admin preview with the site logo for unmapped admin paths", async () => {
    const metadata = await generateMetadata({
      searchParams: Promise.resolve({ redirect: "/admin/some-future-page" }),
    });
    expect(metadata.title).toBe("Admin Portal");
    expect(metadata.openGraph).toMatchObject({
      images: [expect.objectContaining({ url: "/wafflecamp.webp" })],
    });
    expect(metadata.twitter).toMatchObject({ card: "summary" });
  });

  it("falls back to default metadata without a redirect param", async () => {
    expect(await generateMetadata({ searchParams: Promise.resolve({}) })).toEqual({});
  });

  it("ignores external and malformed redirect values", async () => {
    expect(
      await generateMetadata({ searchParams: Promise.resolve({ redirect: "https://evil.example/admin/members" }) }),
    ).toEqual({});
    expect(await generateMetadata({ searchParams: Promise.resolve({ redirect: "//evil.example/x" }) })).toEqual({});
  });
});
