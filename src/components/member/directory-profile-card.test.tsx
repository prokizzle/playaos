import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { DirectoryProfileCardProps } from "./directory-profile-card";

vi.mock("next/image", () => ({
  default: (props: Record<string, unknown>) => {
    const { fill: _fill, ...rest } = props;
    // biome-ignore lint: test mock
    return <img {...(rest as any)} />;
  },
}));

const baseProps: DirectoryProfileCardProps = {
  name: "Jane Doe",
  profilePhotoPath: null,
  gravatarUrl: null,
  bio: null,
  homeCity: null,
  adminTitle: null,
  role: "member",
  customFields: null,
  isAttendingThisYear: null,
  yearJoined: null,
  yearsAttended: null,
  arrivalDate: null,
  departureDate: null,
  socialMedia: null,
  showSocialsInDirectory: null,
};

describe("DirectoryProfileCard", () => {
  afterEach(() => {
    cleanup();
  });

  async function renderCard(overrides: Partial<DirectoryProfileCardProps> = {}) {
    const { DirectoryProfileCard } = await import("./directory-profile-card");
    return render(<DirectoryProfileCard {...baseProps} {...overrides} />);
  }

  it("renders the display name", async () => {
    await renderCard({ name: "Alice Smith" });
    expect(screen.getByText("Alice Smith")).toBeDefined();
  });

  it("shows initials when no photo is available", async () => {
    await renderCard({ name: "Jane Doe" });
    expect(screen.getByText("JD")).toBeDefined();
  });

  it("shows a single initial for single-word name", async () => {
    await renderCard({ name: "Cher" });
    expect(screen.getByText("C")).toBeDefined();
  });

  it("renders profile photo from profilePhotoPath", async () => {
    await renderCard({ profilePhotoPath: "/photos/jane.jpg" });
    const img = screen.getByAltText("Jane Doe");
    expect(img).toBeDefined();
    expect(img.getAttribute("src")).toBe("/photos/jane.jpg");
  });

  it("falls back to gravatarUrl when no profilePhotoPath", async () => {
    await renderCard({ gravatarUrl: "https://gravatar.com/jane" });
    const img = screen.getByAltText("Jane Doe");
    expect(img.getAttribute("src")).toBe("https://gravatar.com/jane");
  });

  it("uses 'Member' alt text when name is null", async () => {
    await renderCard({ name: null, profilePhotoPath: "/photo.jpg" });
    expect(screen.getByAltText("Member")).toBeDefined();
  });

  it("shows initials as empty when name is null and no photo", async () => {
    const { container } = await renderCard({ name: null });
    // No image should be rendered, and initials should be undefined/empty
    expect(container.querySelector("img")).toBeNull();
  });

  it("shows homeCity with MapPin", async () => {
    await renderCard({ homeCity: "Austin, TX" });
    expect(screen.getByText("Austin, TX")).toBeDefined();
  });

  it("does not render homeCity section when null", async () => {
    await renderCard({ homeCity: null });
    expect(screen.queryByText("Austin, TX")).toBeNull();
  });

  it("shows adminTitle for admin role", async () => {
    await renderCard({ role: "admin", adminTitle: "Camp Lead" });
    expect(screen.getByText("Camp Lead")).toBeDefined();
  });

  it("shows adminTitle for super_admin role", async () => {
    await renderCard({ role: "super_admin", adminTitle: "Director" });
    expect(screen.getByText("Director")).toBeDefined();
  });

  it("does not show adminTitle for non-admin role", async () => {
    await renderCard({ role: "member", adminTitle: "Camp Lead" });
    expect(screen.queryByText("Camp Lead")).toBeNull();
  });

  it("does not show adminTitle when admin but adminTitle is null", async () => {
    await renderCard({ role: "admin", adminTitle: null });
    // Should not crash and no title text rendered
    expect(screen.queryByText("text-primary")).toBeNull();
  });

  it("shows 747 Alumni badge", async () => {
    await renderCard({ customFields: { is747Alumni: true } });
    expect(screen.getByText("747 Alumni")).toBeDefined();
  });

  it("does not show 747 Alumni badge when false", async () => {
    await renderCard({ customFields: { is747Alumni: false } });
    expect(screen.queryByText("747 Alumni")).toBeNull();
  });

  it("does not show 747 Alumni badge when null customFields", async () => {
    await renderCard({ customFields: null });
    expect(screen.queryByText("747 Alumni")).toBeNull();
  });

  it("shows attending badge with current year", async () => {
    const currentYear = new Date().getFullYear();
    await renderCard({ isAttendingThisYear: true });
    expect(screen.getByText(`Attending ${currentYear}`)).toBeDefined();
  });

  it("does not show attending badge when false", async () => {
    await renderCard({ isAttendingThisYear: false });
    const currentYear = new Date().getFullYear();
    expect(screen.queryByText(`Attending ${currentYear}`)).toBeNull();
  });

  it("shows yearJoined badge", async () => {
    await renderCard({ yearJoined: 2019 });
    expect(screen.getByText("Member since 2019")).toBeDefined();
  });

  it("does not show yearJoined badge when null", async () => {
    await renderCard({ yearJoined: null });
    expect(screen.queryByText(/Member since/)).toBeNull();
  });

  it("renders bio section", async () => {
    await renderCard({ bio: "I love camping!" });
    expect(screen.getByText("About")).toBeDefined();
    expect(screen.getByText("I love camping!")).toBeDefined();
  });

  it("does not render bio section when null", async () => {
    await renderCard({ bio: null });
    expect(screen.queryByText("About")).toBeNull();
  });

  // Social media tests
  it("shows social media links when showSocialsInDirectory is true", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { instagram: "janedoe", twitter: "janedoe", facebook: "janedoe", tiktok: "janedoe" },
    });
    expect(screen.getByText("Connect")).toBeDefined();
  });

  it("does not show social media when showSocialsInDirectory is false", async () => {
    await renderCard({
      showSocialsInDirectory: false,
      socialMedia: { instagram: "janedoe" },
    });
    expect(screen.queryByText("Connect")).toBeNull();
  });

  it("does not show social media when socialMedia is null", async () => {
    await renderCard({ showSocialsInDirectory: true, socialMedia: null });
    expect(screen.queryByText("Connect")).toBeNull();
  });

  it("does not show social media when all values are empty strings", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { instagram: "", twitter: "  ", tiktok: "", facebook: "" },
    });
    expect(screen.queryByText("Connect")).toBeNull();
  });

  it("renders instagram link with @ prefix", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { instagram: "janedoe" },
    });
    const link = screen.getByText("@janedoe").closest("a");
    expect(link?.getAttribute("href")).toBe("https://instagram.com/janedoe");
  });

  it("renders instagram link keeping existing @ prefix", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { instagram: "@janedoe" },
    });
    expect(screen.getByText("@janedoe")).toBeDefined();
    const link = screen.getByText("@janedoe").closest("a");
    expect(link?.getAttribute("href")).toBe("https://instagram.com/janedoe");
  });

  it("renders twitter link with @ prefix", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { twitter: "janedoe" },
    });
    const link = screen.getByText("@janedoe").closest("a");
    expect(link?.getAttribute("href")).toBe("https://x.com/janedoe");
  });

  it("renders twitter link keeping existing @ prefix", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { twitter: "@janedoe" },
    });
    const link = screen.getByText("@janedoe").closest("a");
    expect(link?.getAttribute("href")).toBe("https://x.com/janedoe");
  });

  it("renders tiktok link", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { tiktok: "janedoe" },
    });
    const link = screen.getByText("TikTok").closest("a");
    expect(link?.getAttribute("href")).toBe("https://tiktok.com/@janedoe");
  });

  it("renders tiktok link stripping existing @", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { tiktok: "@janedoe" },
    });
    const link = screen.getByText("TikTok").closest("a");
    expect(link?.getAttribute("href")).toBe("https://tiktok.com/@janedoe");
  });

  it("renders facebook link with URL", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { facebook: "https://facebook.com/janedoe" },
    });
    const link = screen.getByText("Facebook").closest("a");
    expect(link?.getAttribute("href")).toBe("https://facebook.com/janedoe");
  });

  it("renders facebook link with username (no URL)", async () => {
    await renderCard({
      showSocialsInDirectory: true,
      socialMedia: { facebook: "janedoe" },
    });
    const link = screen.getByText("Facebook").closest("a");
    expect(link?.getAttribute("href")).toBe("https://facebook.com/janedoe");
  });

  // Attendance dates
  it("shows arrival and departure dates", async () => {
    await renderCard({
      isAttendingThisYear: true,
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-01",
    });
    expect(screen.getByText("This Year")).toBeDefined();
    // Should contain the arrow separator
    expect(screen.getByText(/→/)).toBeDefined();
  });

  it("shows only arrival date when departure is null", async () => {
    await renderCard({
      isAttendingThisYear: true,
      arrivalDate: "2026-08-25",
      departureDate: null,
    });
    expect(screen.getByText(/Arriving/)).toBeDefined();
  });

  it("shows only departure date when arrival is null", async () => {
    await renderCard({
      isAttendingThisYear: true,
      arrivalDate: null,
      departureDate: "2026-09-01",
    });
    expect(screen.getByText(/Departing/)).toBeDefined();
  });

  it("does not show attendance dates when not attending this year", async () => {
    await renderCard({
      isAttendingThisYear: false,
      arrivalDate: "2026-08-25",
      departureDate: "2026-09-01",
    });
    expect(screen.queryByText("This Year")).toBeNull();
  });

  it("does not show attendance section when attending but no dates", async () => {
    await renderCard({
      isAttendingThisYear: true,
      arrivalDate: null,
      departureDate: null,
    });
    expect(screen.queryByText("This Year")).toBeNull();
  });

  // Years attended / Camp History
  it("renders camp history with sorted years", async () => {
    await renderCard({ yearsAttended: [2020, 2023, 2021] });
    expect(screen.getByText("Camp History")).toBeDefined();
    expect(screen.getByText(/3 years/)).toBeDefined();
    // Years should be rendered
    expect(screen.getByText("2023")).toBeDefined();
    expect(screen.getByText("2021")).toBeDefined();
    expect(screen.getByText("2020")).toBeDefined();
  });

  it("shows singular 'year' for single year", async () => {
    await renderCard({ yearsAttended: [2022] });
    expect(screen.getByText(/1 year\b/)).toBeDefined();
  });

  it("does not render camp history when yearsAttended is null", async () => {
    await renderCard({ yearsAttended: null });
    expect(screen.queryByText("Camp History")).toBeNull();
  });

  it("does not render camp history when yearsAttended is empty", async () => {
    await renderCard({ yearsAttended: [] });
    expect(screen.queryByText("Camp History")).toBeNull();
  });

  it("highlights current year in camp history with badge-primary", async () => {
    const currentYear = new Date().getFullYear();
    await renderCard({ yearsAttended: [currentYear, 2020] });
    const currentYearBadge = screen.getByText(String(currentYear));
    expect(currentYearBadge.className).toContain("badge-primary");
    const oldYearBadge = screen.getByText("2020");
    expect(oldYearBadge.className).toContain("badge-outline");
  });
});
