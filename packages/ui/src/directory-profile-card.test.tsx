import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { DirectoryProfileCard } from "./directory-profile-card";

// next/image renders as a plain img in the jsdom test environment
vi.mock("next/image", () => ({
  // biome-ignore lint/performance/noImgElement: intentional mock for jsdom — next/image can't render in tests
  default: ({ src, alt }: { src: string; alt: string }) => <img src={src} alt={alt} />,
}));

const BASE_PROPS = {
  name: "Alice Smith",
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
  it("renders the member name", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} />);
    expect(screen.getByText("Alice Smith")).toBeInTheDocument();
  });

  it("renders initials when no photo is provided", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} />);
    expect(screen.getByText("AS")).toBeInTheDocument();
  });

  it("renders a photo when profilePhotoPath is provided", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} profilePhotoPath="https://example.com/photo.jpg" />);
    expect(screen.getByAltText("Alice Smith")).toHaveAttribute("src", "https://example.com/photo.jpg");
  });

  it("renders bio when provided", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} bio="I love camping." />);
    expect(screen.getByText("About")).toBeInTheDocument();
    expect(screen.getByText("I love camping.")).toBeInTheDocument();
  });

  it("does not render bio section when bio is null", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} />);
    expect(screen.queryByText("About")).toBeNull();
  });

  it("renders home city", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} homeCity="San Francisco, CA" />);
    expect(screen.getByText("San Francisco, CA")).toBeInTheDocument();
  });

  it("renders admin title for admin role", () => {
    // biome-ignore lint/a11y/useValidAriaRole: role is a domain concept (camp role), not an ARIA attribute
    render(<DirectoryProfileCard {...BASE_PROPS} role="admin" adminTitle="Camp Lead" />);
    expect(screen.getByText("Camp Lead")).toBeInTheDocument();
  });

  it("does not render admin title for non-admin role", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} adminTitle="Camp Lead" />);
    expect(screen.queryByText("Camp Lead")).toBeNull();
  });

  it("renders 747 Alumni badge when customField is set", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} customFields={{ is747Alumni: true }} />);
    expect(screen.getByText("747 Alumni")).toBeInTheDocument();
  });

  it("renders Instagram link when socials are visible", () => {
    render(
      <DirectoryProfileCard {...BASE_PROPS} socialMedia={{ instagram: "alicesmith" }} showSocialsInDirectory={true} />,
    );
    expect(screen.getByRole("link", { name: /@alicesmith/i })).toHaveAttribute(
      "href",
      "https://instagram.com/alicesmith",
    );
  });

  it("encodes social handles before rendering platform links", () => {
    render(
      <DirectoryProfileCard
        {...BASE_PROPS}
        socialMedia={{ instagram: "../../evil", twitter: "evil.com/?x=1", tiktok: "@../../evil" }}
        showSocialsInDirectory={true}
      />,
    );

    expect(screen.getByRole("link", { name: /@..\/..\/evil/i })).toHaveAttribute(
      "href",
      "https://instagram.com/..%2F..%2Fevil",
    );
    expect(screen.getByRole("link", { name: /@evil.com\/\?x=1/i })).toHaveAttribute(
      "href",
      "https://x.com/evil.com%2F%3Fx%3D1",
    );
    expect(screen.getByRole("link", { name: "TikTok" })).toHaveAttribute("href", "https://tiktok.com/@..%2F..%2Fevil");
  });

  it("does not preserve unsafe Facebook URLs", () => {
    render(
      <DirectoryProfileCard
        {...BASE_PROPS}
        socialMedia={{ facebook: "javascript:alert(1)" }}
        showSocialsInDirectory={true}
      />,
    );

    expect(screen.getByRole("link", { name: /facebook/i })).toHaveAttribute(
      "href",
      "https://facebook.com/javascript%3Aalert(1)",
    );
  });

  it("treats non-HTTPS Facebook URLs as handles", () => {
    render(
      <DirectoryProfileCard
        {...BASE_PROPS}
        socialMedia={{ facebook: "http://evil.example/profile" }}
        showSocialsInDirectory={true}
      />,
    );

    expect(screen.getByRole("link", { name: /facebook/i })).toHaveAttribute(
      "href",
      "https://facebook.com/http%3A%2F%2Fevil.example%2Fprofile",
    );
  });

  it("renders every new-tab social link with opener protection", () => {
    render(
      <DirectoryProfileCard
        {...BASE_PROPS}
        socialMedia={{ instagram: "alicesmith", twitter: "alice", tiktok: "alice", facebook: "alice.smith" }}
        showSocialsInDirectory={true}
      />,
    );

    const newTabLinks = screen.getAllByRole("link").filter((link) => link.getAttribute("target") === "_blank");

    expect(newTabLinks).toHaveLength(4);
    for (const link of newTabLinks) {
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
    }
  });

  it("does not render socials when showSocialsInDirectory is false", () => {
    render(
      <DirectoryProfileCard {...BASE_PROPS} socialMedia={{ instagram: "alicesmith" }} showSocialsInDirectory={false} />,
    );
    expect(screen.queryByText("Connect")).toBeNull();
  });

  it("renders years attended history sorted descending", () => {
    render(<DirectoryProfileCard {...BASE_PROPS} yearsAttended={[2021, 2023, 2022]} />);
    expect(screen.getByText("Camp History")).toBeInTheDocument();
    const years = screen.getAllByText(/^\d{4}$/);
    expect(years.map((n) => n.textContent)).toEqual(["2023", "2022", "2021"]);
  });

  it("renders arrival and departure dates when attending", () => {
    render(
      <DirectoryProfileCard
        {...BASE_PROPS}
        isAttendingThisYear={true}
        arrivalDate="2026-08-25"
        departureDate="2026-09-01"
      />,
    );
    expect(screen.getByText("This Year")).toBeInTheDocument();
    // The → separator appears only when both arrival and departure are rendered
    expect(screen.getByText(/→/)).toBeInTheDocument();
  });

  it("applies className to the root element", () => {
    const { container } = render(<DirectoryProfileCard {...BASE_PROPS} className="card bg-base-100" />);
    expect(container.firstChild).toHaveClass("card", "bg-base-100");
  });
});
