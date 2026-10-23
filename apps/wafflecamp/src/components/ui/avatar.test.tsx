import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Avatar } from "./avatar";

vi.mock("next/image", () => ({
  default: ({
    src,
    alt,
    onError,
    ...rest
  }: {
    src: string;
    alt: string;
    onError?: () => void;
    [key: string]: unknown;
  }) => <img src={src} alt={alt} onError={onError} {...rest} />,
}));

describe("Avatar", () => {
  it("renders initials when no image url is provided", () => {
    render(<Avatar name="Jane Doe" />);
    expect(screen.getByText("JD")).toBeInTheDocument();
  });

  it("renders image when photoUrl is provided", () => {
    render(<Avatar name="Jane Doe" photoUrl="https://example.com/photo.jpg" />);
    const img = screen.getByRole("img");
    expect(img).toHaveAttribute("src", "https://example.com/photo.jpg");
  });

  it("falls back to initials when image fails to load (onError branch)", () => {
    render(<Avatar name="Jane Doe" photoUrl="https://example.com/photo.jpg" />);
    const img = screen.getByRole("img");

    fireEvent.error(img);

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("JD")).toBeInTheDocument();
  });

  it("falls back to gravatarUrl when photoUrl fails to load", () => {
    render(
      <Avatar
        name="Jane Doe"
        photoUrl="https://example.com/photo.jpg"
        gravatarUrl="https://gravatar.com/avatar/fallback"
      />,
    );
    const img = screen.getByRole("img");

    fireEvent.error(img);

    expect(screen.getByRole("img")).toHaveAttribute("src", "https://gravatar.com/avatar/fallback");
  });

  it("falls back to initials when photoUrl and gravatarUrl both fail to load", () => {
    render(
      <Avatar
        name="Jane Doe"
        photoUrl="https://example.com/photo.jpg"
        gravatarUrl="https://gravatar.com/avatar/fallback"
      />,
    );

    fireEvent.error(screen.getByRole("img"));
    fireEvent.error(screen.getByRole("img"));

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("JD")).toBeInTheDocument();
  });

  it("prefers photoUrl over gravatarUrl", () => {
    render(
      <Avatar name="Jane Doe" photoUrl="https://example.com/photo.jpg" gravatarUrl="https://gravatar.com/avatar" />,
    );
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://example.com/photo.jpg");
  });

  it("falls back to gravatarUrl when photoUrl is not provided", () => {
    render(<Avatar name="Jane Doe" gravatarUrl="https://gravatar.com/avatar" />);
    expect(screen.getByRole("img")).toHaveAttribute("src", "https://gravatar.com/avatar");
  });

  it("renders initials when name is null", () => {
    render(<Avatar name={null} />);
    // getInitials("") returns "" — just ensure it renders without crash
    const container = document.querySelector(".avatar");
    expect(container).toBeTruthy();
  });
});
