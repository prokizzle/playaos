// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ApplicationSocials } from "./application-socials";

describe("ApplicationSocials", () => {
  it("renders plain text when nothing is linkable", () => {
    render(<ApplicationSocials socials="just hanging at the playa" />);
    expect(screen.getByText("just hanging at the playa")).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders Instagram and X links for mixed free text", () => {
    render(<ApplicationSocials socials={"IG: sparkle\nalso on https://x.com/sparkle"} />);
    const links = screen.getAllByRole("link");
    expect(links.map((l) => l.getAttribute("href"))).toEqual([
      "https://instagram.com/sparkle",
      "https://x.com/sparkle",
    ]);
    for (const link of links) {
      expect(link).toHaveAttribute("rel", "noopener noreferrer");
      expect(link).toHaveAttribute("target", "_blank");
    }
  });
});
