import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ProfileCard } from "./profile-card";

vi.mock("next/image", () => ({
  default: ({ fill: _fill, src, alt, ...rest }: Record<string, unknown>) => (
    // biome-ignore lint/performance/noImgElement: test mock for Next.js Image component
    <img src={src as string} alt={alt as string} {...rest} />
  ),
}));

const baseProps = {
  name: "Alice Smith",
  firstName: "Alice",
  playaName: null,
  homeCity: null,
  bio: null,
  yearsAttended: null,
  photoUrl: null,
  gravatarUrl: null,
};

describe("ProfileCard", () => {
  it("renders gravatar when no uploaded photo is provided", () => {
    render(<ProfileCard {...baseProps} gravatarUrl="https://gravatar.com/avatar/fallback" />);

    expect(screen.getByRole("img")).toHaveAttribute("src", "https://gravatar.com/avatar/fallback");
  });

  it("prefers uploaded photo over gravatar", () => {
    render(
      <ProfileCard
        {...baseProps}
        photoUrl="https://example.com/photo.jpg"
        gravatarUrl="https://gravatar.com/avatar/fallback"
      />,
    );

    expect(screen.getByRole("img")).toHaveAttribute("src", "https://example.com/photo.jpg");
  });

  it("does not mutate the yearsAttended prop", () => {
    const yearsAttended = [2022, 2024, 2023];

    render(<ProfileCard {...baseProps} yearsAttended={yearsAttended} />);

    expect(yearsAttended).toEqual([2022, 2024, 2023]);
    expect(screen.getByText("2024")).toBeInTheDocument();
    expect(screen.getByText("2023")).toBeInTheDocument();
    expect(screen.getByText("2022")).toBeInTheDocument();
  });
});
