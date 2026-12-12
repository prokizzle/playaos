import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mockRequirePlatformUser = vi.hoisted(() => vi.fn());
const mockIsPlatformStaff = vi.hoisted(() => vi.fn());
const mockFindMany = vi.hoisted(() => vi.fn());

vi.mock("@/lib/platform-auth", () => ({ requirePlatformUser: mockRequirePlatformUser }));
vi.mock("@playa-os/db", () => ({
  dbAdmin: { query: { organizations: { findMany: mockFindMany } } },
  organizations: { ownerSupabaseUserId: "organizations.ownerSupabaseUserId" },
  isPlatformStaff: mockIsPlatformStaff,
}));
vi.mock("@playa-os/shared", () => ({ BASE_DOMAIN: "playaos.app" }));

const { default: OrgsPage } = await import("./page");

async function renderPage() {
  render(await OrgsPage());
}

describe("OrgsPage", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mockRequirePlatformUser.mockResolvedValue({ id: "user-1" });
    mockFindMany.mockResolvedValue([]);
  });

  it("shows a provisioning message with a contact link, and no create link, to non-staff with no orgs", async () => {
    mockIsPlatformStaff.mockResolvedValue(false);
    await renderPage();

    expect(screen.getByText(/camps are provisioned by PlayaOS/i)).toBeTruthy();
    const contact = screen.getByRole("link", { name: /request a camp/i });
    expect(contact.getAttribute("href")).toMatch(/^mailto:/);
    expect(document.querySelector('a[href="/orgs/new"]')).toBeNull();
  });

  it("offers the create link to platform staff", async () => {
    mockIsPlatformStaff.mockResolvedValue(true);
    await renderPage();

    expect(document.querySelector('a[href="/orgs/new"]')).not.toBeNull();
  });
});
