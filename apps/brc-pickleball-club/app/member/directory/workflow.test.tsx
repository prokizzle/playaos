// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { session, directory, org } = vi.hoisted(() => ({ session: vi.fn(), directory: vi.fn(), org: vi.fn() }));
vi.mock("next/image", () => ({
  default: ({ src, alt, fill }: { src: string; alt: string; fill?: boolean }) => (
    // eslint-disable-next-line @next/next/no-img-element -- jsdom mock exposes Next Image props without its optimizer.
    <img src={src} alt={alt} data-fill={String(fill)} />
  ),
}));
vi.mock("@/lib/playaos/session", () => ({ getMemberSession: session }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
  notFound: () => {
    throw new Error("not-found");
  },
}));
import DirectoryPage from "./page";
import DirectoryDetailPage from "./[id]/page";

beforeEach(() => {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://fixture.supabase.co");
  directory.mockReset();
  org.mockReset().mockResolvedValue({ id: "org", configuredActiveCampYear: 2027 });
  session.mockReset().mockResolvedValue({
    claims: { profileId: "profile", orgId: "org" },
    client: { org: { get: org }, members: { directory } },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

it("renders safe profiles even without social sharing, and detail uses the same member-safe contract", async () => {
  const safe = {
    id: "other",
    name: "Taylor R.",
    bio: "Safe biography",
    profilePhotoPath: null,
    homeCity: null,
    role: "member",
    yearJoined: 2024,
    yearsAttended: [],
    showSocialsInDirectory: false,
    socialMedia: null,
  };
  directory.mockResolvedValue({ data: [safe], nextCursor: null, total: 1 });
  render(await DirectoryPage());
  expect(screen.getByText("Taylor R.")).toBeTruthy();
  expect(screen.getByRole("link", { name: "View Taylor R.'s profile" }).getAttribute("href")).toBe(
    "/member/directory/other",
  );
  cleanup();
  render(await DirectoryDetailPage({ params: Promise.resolve({ id: "other" }) }));
  expect(screen.getByText("Safe biography")).toBeTruthy();
  expect(directory).toHaveBeenLastCalledWith({ id: "other" });
});

it("distinguishes a safe missing profile from upstream unavailability", async () => {
  directory.mockResolvedValue({ data: [], nextCursor: null, total: 0 });
  await expect(DirectoryDetailPage({ params: Promise.resolve({ id: "missing" }) })).rejects.toThrow("not-found");
  const unavailable = Object.assign(new Error("Directory unavailable"), { status: 503 });
  directory.mockRejectedValue(unavailable);
  await expect(DirectoryPage()).rejects.toBe(unavailable);
  await expect(DirectoryDetailPage({ params: Promise.resolve({ id: "missing" }) })).rejects.toBe(unavailable);
});

it("redirects a missing session before any directory request", async () => {
  session.mockResolvedValue(null);
  await expect(DirectoryPage()).rejects.toThrow("redirect:/sign-in?return_to=/member/directory");
  await expect(DirectoryDetailPage({ params: Promise.resolve({ id: "other" }) })).rejects.toThrow("redirect:/sign-in");
  expect(directory).not.toHaveBeenCalled();
});

it("renders supported uploaded photos in bounded relative avatars on list and detail", async () => {
  const photo = "https://fixture.supabase.co/storage/v1/object/public/profile-photos/avatar.png";
  directory.mockResolvedValue({
    data: [
      {
        id: "other",
        name: "Taylor",
        bio: null,
        profilePhotoPath: photo,
        homeCity: null,
        role: "member",
        yearJoined: null,
        yearsAttended: [],
        showSocialsInDirectory: false,
        socialMedia: null,
      },
    ],
    nextCursor: null,
    total: 1,
  });
  for (const page of [() => DirectoryPage(), () => DirectoryDetailPage({ params: Promise.resolve({ id: "other" }) })]) {
    const { container } = render(await page());
    const image = screen.getByRole("img", { name: "Taylor" });
    expect(image.getAttribute("src")).toBe(photo);
    expect(image.getAttribute("data-fill")).toBe("true");
    const styled = container.querySelector('[class*="first-child"]');
    expect(styled?.className).toContain("[&>div:first-child>div:first-child]:relative");
    expect(styled?.className).toContain("[&>div:first-child>div:first-child]:h-24");
    expect(styled?.className).toContain("[&>div:first-child>div:first-child]:w-24");
    cleanup();
  }
});
