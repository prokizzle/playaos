import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { Avatar } from "./avatar";

vi.mock("next/image", () => ({
  default: ({ fill: _fill, src, alt, onError, ...rest }: Record<string, unknown>) => (
    // biome-ignore lint/performance/noImgElement: test mock for Next.js Image component
    <img src={src as string} alt={alt as string} onError={onError as () => void} {...rest} />
  ),
}));

describe("Avatar", () => {
  it("falls back to initials when the only image fails to load", () => {
    render(<Avatar name="Jane Doe" photoUrl="https://example.com/photo.jpg" />);

    fireEvent.error(screen.getByRole("img"));

    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText("JD")).toBeInTheDocument();
  });

  it("falls back from uploaded photo to gravatar", () => {
    render(
      <Avatar
        name="Jane Doe"
        photoUrl="https://example.com/photo.jpg"
        gravatarUrl="https://gravatar.com/avatar/fallback"
      />,
    );

    fireEvent.error(screen.getByRole("img"));

    expect(screen.getByRole("img")).toHaveAttribute("src", "https://gravatar.com/avatar/fallback");
  });

  it("falls back to initials when uploaded photo and gravatar fail", () => {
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
});
