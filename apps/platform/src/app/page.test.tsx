import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequirePlatformUser = vi.hoisted(() => vi.fn());
const mockIsPlatformStaff = vi.hoisted(() => vi.fn());
const mockFindMany = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser: mockRequirePlatformUser }));
vi.mock("@playa-os/db", () => ({
  dbAdmin: { query: { organizations: { findMany: mockFindMany } }, select: vi.fn() },
  organizations: { ownerSupabaseUserId: "organizations.ownerSupabaseUserId" },
  profiles: {},
  isPlatformStaff: mockIsPlatformStaff,
}));
vi.mock("@playa-os/shared", () => ({ BASE_DOMAIN: "playaos.app" }));

const { default: ConsoleDashboardPage } = await import("./page");

describe("ConsoleDashboardPage with zero orgs", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockRequirePlatformUser.mockResolvedValue({ id: "user-1" });
    mockFindMany.mockResolvedValue([]);
  });

  it("tells non-staff camps are provisioned by PlayaOS instead of offering self-serve creation", async () => {
    mockIsPlatformStaff.mockResolvedValue(false);
    render(await ConsoleDashboardPage());

    expect(screen.getByText(/camps are provisioned by PlayaOS/i)).toBeTruthy();
    expect(document.querySelector('a[href="/orgs/new"]')).toBeNull();
    expect(screen.getByRole("link", { name: /request a camp/i }).getAttribute("href")).toMatch(/^mailto:/);
  });

  it("keeps the create link for platform staff", async () => {
    mockIsPlatformStaff.mockResolvedValue(true);
    render(await ConsoleDashboardPage());

    expect(document.querySelector('a[href="/orgs/new"]')).not.toBeNull();
  });
});
