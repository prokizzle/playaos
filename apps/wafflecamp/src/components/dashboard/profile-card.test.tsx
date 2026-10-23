import type React from "react";

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ProfileCard } from "./profile-card";

vi.mock("next/image", () => ({
  default: ({ src, alt, ...rest }: { src: string; alt: string; [key: string]: unknown }) => (
    <img src={src} alt={alt} {...rest} />
  ),
}));

vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode; [key: string]: unknown }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const baseProps = {
  name: "Jane Doe",
  firstName: "Jane",
};

describe("ProfileCard", () => {
  it("renders the firstName when no playaName is set", () => {
    render(<ProfileCard {...baseProps} />);
    expect(screen.getByText("Jane")).toBeInTheDocument();
    expect(screen.getByText("No playa name yet")).toBeInTheDocument();
  });

  it("renders playaName when provided and shows real name underneath", () => {
    render(<ProfileCard {...baseProps} playaName="Spark" />);
    expect(screen.getByText("Spark")).toBeInTheDocument();
    expect(screen.getByText("Jane Doe")).toBeInTheDocument();
  });

  it("shows homeCity when provided", () => {
    render(<ProfileCard {...baseProps} homeCity="San Francisco" />);
    expect(screen.getByText("San Francisco")).toBeInTheDocument();
  });

  it("shows 'No city yet' placeholder when homeCity is absent", () => {
    render(<ProfileCard {...baseProps} />);
    expect(screen.getByText("No city yet")).toBeInTheDocument();
  });

  it("shows bio when provided", () => {
    render(<ProfileCard {...baseProps} bio="I love waffles." />);
    expect(screen.getByText("I love waffles.")).toBeInTheDocument();
  });

  it("shows 'No bio yet' placeholder when bio is absent", () => {
    render(<ProfileCard {...baseProps} />);
    expect(screen.getByText("No bio yet")).toBeInTheDocument();
  });

  it("shows year badges when yearsAttended is provided", () => {
    render(<ProfileCard {...baseProps} yearsAttended={[2022, 2023, 2024]} />);
    expect(screen.getByText("2022")).toBeInTheDocument();
    expect(screen.getByText("2023")).toBeInTheDocument();
  });

  it("does not mutate the yearsAttended prop", () => {
    const yearsAttended = [2022, 2024, 2023];

    render(<ProfileCard {...baseProps} yearsAttended={yearsAttended} />);

    expect(yearsAttended).toEqual([2022, 2024, 2023]);
  });

  it("shows burn count badge", () => {
    render(<ProfileCard {...baseProps} yearsAttended={[2021, 2022, 2023]} />);
    // Badge shows count
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("shows 'No burns yet' placeholder when yearsAttended is empty", () => {
    render(<ProfileCard {...baseProps} yearsAttended={[]} />);
    expect(screen.getByText("No burns yet")).toBeInTheDocument();
  });

  it("shows +N overflow badge when more than 4 years attended (line 87)", () => {
    render(<ProfileCard {...baseProps} yearsAttended={[2019, 2020, 2021, 2022, 2023, 2024]} />);
    // Only first 4 years shown as badges + overflow badge
    expect(screen.getByText("+2")).toBeInTheDocument();
  });

  it("renders photo when photoUrl is provided", () => {
    render(<ProfileCard {...baseProps} photoUrl="https://example.com/photo.jpg" />);
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://example.com/photo.jpg");
  });

  it("renders gravatar when no photoUrl is provided", () => {
    render(<ProfileCard {...baseProps} gravatarUrl="https://gravatar.com/avatar/fallback" />);
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://gravatar.com/avatar/fallback");
  });

  it("renders initial letter when photoUrl is not provided", () => {
    render(<ProfileCard {...baseProps} />);
    // Shows first letter of displayName
    expect(screen.getByText("J")).toBeInTheDocument();
  });
});
