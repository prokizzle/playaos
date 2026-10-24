import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DirectoryProfileCard, type DirectoryProfileCardProps } from "./directory-profile-card";

// Mock next/image to avoid Next.js image optimization issues in tests
vi.mock("next/image", () => ({
  default: ({ src, alt, ...rest }: { src: string; alt: string; [k: string]: unknown }) => (
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text
    <img src={src} alt={alt} {...rest} />
  ),
}));

const baseProps: DirectoryProfileCardProps = {
  name: "Alice Smith",
  profilePhotoPath: null,
  gravatarUrl: null,
  bio: null,
  homeCity: null,
  teamName: null,
  role: null,
  is747Alumni: null,
  isAttendingThisYear: null,
  yearJoined: null,
  yearsAttended: null,
  arrivalDate: null,
  departureDate: null,
  socialMedia: null,
  showSocialsInDirectory: null,
};

describe("DirectoryProfileCard — name and photo", () => {
  it("renders display name", () => {
    render(<DirectoryProfileCard {...baseProps} />);
    expect(screen.getByText("Alice Smith")).toBeInTheDocument();
  });

  it("renders initials when no photo present", () => {
    render(<DirectoryProfileCard {...baseProps} profilePhotoPath={null} gravatarUrl={null} />);
    expect(screen.getByText("AS")).toBeInTheDocument();
  });

  it("renders profile photo when path provided", () => {
    render(<DirectoryProfileCard {...baseProps} profilePhotoPath="/photo.jpg" />);
    expect(screen.getByAltText("Alice Smith")).toHaveAttribute("src", "/photo.jpg");
  });

  it("falls back to gravatar URL when no profile photo", () => {
    render(<DirectoryProfileCard {...baseProps} profilePhotoPath={null} gravatarUrl="https://gravatar.test/x" />);
    expect(screen.getByAltText("Alice Smith")).toHaveAttribute("src", "https://gravatar.test/x");
  });

  it("uses 'Member' alt text when name is null", () => {
    render(<DirectoryProfileCard {...baseProps} name={null} profilePhotoPath="/photo.jpg" />);
    expect(screen.getByAltText("Member")).toBeInTheDocument();
  });
});

describe("DirectoryProfileCard — conditional sections", () => {
  it.each([
    ["admin with team shows team name", { role: "admin", teamName: "Kitchen" }, true],
    ["non-admin with team hides team name", { role: "member", teamName: "Kitchen" }, false],
    ["admin without team hides team name", { role: "admin", teamName: null }, false],
  ])("%s", (_, override, shouldShow) => {
    render(<DirectoryProfileCard {...baseProps} {...override} />);
    if (shouldShow) {
      expect(screen.getByText("Kitchen")).toBeInTheDocument();
    } else {
      expect(screen.queryByText("Kitchen")).not.toBeInTheDocument();
    }
  });

  it.each([
    ["renders home city when set", { homeCity: "Austin" }, true],
    ["hides home city section when null", { homeCity: null }, false],
  ])("%s", (_, override, shouldShow) => {
    render(<DirectoryProfileCard {...baseProps} {...override} />);
    if (shouldShow) expect(screen.getByText("Austin")).toBeInTheDocument();
    else expect(screen.queryByText("Austin")).not.toBeInTheDocument();
  });

  it.each([
    ["renders 747 Alumni badge", { is747Alumni: true }, true],
    ["hides 747 Alumni badge when false", { is747Alumni: false }, false],
    ["hides 747 Alumni badge when null", { is747Alumni: null }, false],
  ])("%s", (_, override, shouldShow) => {
    render(<DirectoryProfileCard {...baseProps} {...override} />);
    if (shouldShow) expect(screen.getByText("747 Alumni")).toBeInTheDocument();
    else expect(screen.queryByText("747 Alumni")).not.toBeInTheDocument();
  });

  it("renders 'Attending {year}' badge when isAttendingThisYear is true", () => {
    const year = new Date().getFullYear();
    render(<DirectoryProfileCard {...baseProps} isAttendingThisYear={true} />);
    expect(screen.getByText(`Attending ${year}`)).toBeInTheDocument();
  });

  it("uses the supplied attendance year when the server clock is in a different camp year", () => {
    const clockYear = vi.spyOn(Date.prototype, "getFullYear").mockReturnValue(2026);
    try {
      render(
        <DirectoryProfileCard
          {...baseProps}
          isAttendingThisYear={true}
          attendanceYear={2027}
          yearsAttended={[2026, 2027]}
        />,
      );
      expect(screen.getByText("Attending 2027")).toBeInTheDocument();
      expect(screen.queryByText("Attending 2026")).not.toBeInTheDocument();
      expect(screen.getByText("2027")).toHaveClass("badge-primary");
      expect(screen.getByText("2026")).toHaveClass("badge-outline");
    } finally {
      clockYear.mockRestore();
    }
  });

  it.each([
    ["renders 'Member since {year}' when yearJoined set", { yearJoined: 2020 }, "Member since 2020", true],
    ["hides member-since when yearJoined null", { yearJoined: null }, "Member since", false],
  ])("%s", (_, override, label, shouldShow) => {
    render(<DirectoryProfileCard {...baseProps} {...override} />);
    if (shouldShow) expect(screen.getByText(label)).toBeInTheDocument();
    else expect(screen.queryByText(label)).not.toBeInTheDocument();
  });

  it.each([
    ["renders bio when set", { bio: "Camp builder" }, true],
    ["hides bio section when null", { bio: null }, false],
  ])("%s", (_, override, shouldShow) => {
    render(<DirectoryProfileCard {...baseProps} {...override} />);
    if (shouldShow) {
      expect(screen.getByText("About")).toBeInTheDocument();
      expect(screen.getByText("Camp builder")).toBeInTheDocument();
    } else {
      expect(screen.queryByText("About")).not.toBeInTheDocument();
    }
  });
});

describe("DirectoryProfileCard — social media", () => {
  it("hides Connect section when showSocialsInDirectory is false", () => {
    render(
      <DirectoryProfileCard {...baseProps} showSocialsInDirectory={false} socialMedia={{ instagram: "sparkle" }} />,
    );
    expect(screen.queryByText("Connect")).not.toBeInTheDocument();
  });

  it("hides Connect section when no socials are present", () => {
    render(<DirectoryProfileCard {...baseProps} showSocialsInDirectory={true} socialMedia={{}} />);
    expect(screen.queryByText("Connect")).not.toBeInTheDocument();
  });

  it("renders instagram link with @ prefix when handle has no @", () => {
    render(
      <DirectoryProfileCard {...baseProps} showSocialsInDirectory={true} socialMedia={{ instagram: "sparkle" }} />,
    );
    const link = screen.getByRole("link", { name: /sparkle/i });
    expect(link).toHaveAttribute("href", "https://instagram.com/sparkle");
    expect(link).toHaveTextContent("@sparkle");
  });

  it("renders instagram link preserving existing @ prefix", () => {
    render(
      <DirectoryProfileCard {...baseProps} showSocialsInDirectory={true} socialMedia={{ instagram: "@withat" }} />,
    );
    expect(screen.getByText("@withat")).toBeInTheDocument();
  });

  it("renders twitter link", () => {
    render(<DirectoryProfileCard {...baseProps} showSocialsInDirectory={true} socialMedia={{ twitter: "sparkle" }} />);
    expect(screen.getByRole("link", { name: /sparkle/i })).toHaveAttribute("href", "https://x.com/sparkle");
  });

  it("renders tiktok link", () => {
    render(<DirectoryProfileCard {...baseProps} showSocialsInDirectory={true} socialMedia={{ tiktok: "sparkle" }} />);
    expect(screen.getByRole("link", { name: /TikTok/i })).toHaveAttribute("href", "https://tiktok.com/@sparkle");
  });

  it("renders facebook link with full URL when handle starts with http", () => {
    render(
      <DirectoryProfileCard
        {...baseProps}
        showSocialsInDirectory={true}
        socialMedia={{ facebook: "https://facebook.com/full" }}
      />,
    );
    expect(screen.getByRole("link", { name: /Facebook/i })).toHaveAttribute("href", "https://facebook.com/full");
  });

  it("renders facebook link with prepended base URL when handle is bare", () => {
    render(
      <DirectoryProfileCard {...baseProps} showSocialsInDirectory={true} socialMedia={{ facebook: "myhandle" }} />,
    );
    expect(screen.getByRole("link", { name: /Facebook/i })).toHaveAttribute("href", "https://facebook.com/myhandle");
  });
});

describe("DirectoryProfileCard — attendance dates", () => {
  it("hides attendance section when not attending", () => {
    render(
      <DirectoryProfileCard
        {...baseProps}
        isAttendingThisYear={false}
        arrivalDate="2026-08-24"
        departureDate="2026-09-01"
      />,
    );
    expect(screen.queryByText("This Year")).not.toBeInTheDocument();
  });

  it("hides attendance section when attending but no dates set", () => {
    render(<DirectoryProfileCard {...baseProps} isAttendingThisYear={true} arrivalDate={null} departureDate={null} />);
    expect(screen.queryByText("This Year")).not.toBeInTheDocument();
  });

  it("renders date range when both arrival and departure are set", () => {
    render(
      <DirectoryProfileCard
        {...baseProps}
        isAttendingThisYear={true}
        arrivalDate="2026-08-24"
        departureDate="2026-09-01"
      />,
    );
    expect(screen.getByText("This Year")).toBeInTheDocument();
    // Match arrival → departure pattern (allow timezone-shifted day-of-month)
    expect(screen.getByText(/Aug \d+.*(Aug 31|Sep \d+)/)).toBeInTheDocument();
  });

  it("renders 'Arriving' label when only arrivalDate is set", () => {
    render(
      <DirectoryProfileCard {...baseProps} isAttendingThisYear={true} arrivalDate="2026-08-24" departureDate={null} />,
    );
    expect(screen.getByText(/Arriving/)).toBeInTheDocument();
  });

  it("renders 'Departing' label when only departureDate is set", () => {
    render(
      <DirectoryProfileCard {...baseProps} isAttendingThisYear={true} arrivalDate={null} departureDate="2026-09-01" />,
    );
    expect(screen.getByText(/Departing/)).toBeInTheDocument();
  });
});

describe("DirectoryProfileCard — years attended history", () => {
  it("hides history section when yearsAttended is null", () => {
    render(<DirectoryProfileCard {...baseProps} yearsAttended={null} />);
    expect(screen.queryByText(/Waffles & House History/)).not.toBeInTheDocument();
  });

  it("hides history section when yearsAttended is empty", () => {
    render(<DirectoryProfileCard {...baseProps} yearsAttended={[]} />);
    expect(screen.queryByText(/Waffles & House History/)).not.toBeInTheDocument();
  });

  it("renders history with singular '1 year' label", () => {
    render(<DirectoryProfileCard {...baseProps} yearsAttended={[2020]} />);
    expect(screen.getByText(/Waffles & House History/)).toBeInTheDocument();
    expect(screen.getByText(/\(1 year\)/)).toBeInTheDocument();
    expect(screen.getByText("2020")).toBeInTheDocument();
  });

  it("renders history with plural 'N years' label and sorts descending", () => {
    render(<DirectoryProfileCard {...baseProps} yearsAttended={[2020, 2024, 2022]} />);
    expect(screen.getByText(/\(3 years\)/)).toBeInTheDocument();
    const yearBadges = ["2024", "2022", "2020"];
    for (const y of yearBadges) {
      expect(screen.getByText(y)).toBeInTheDocument();
    }
  });

  it("highlights current year with primary badge", () => {
    const currentYear = new Date().getFullYear();
    render(<DirectoryProfileCard {...baseProps} yearsAttended={[currentYear, 2020]} />);
    const badge = screen.getByText(String(currentYear));
    expect(badge.className).toContain("badge-primary");
  });
});
