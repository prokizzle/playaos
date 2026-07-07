// @vitest-environment jsdom

import type { ReactNode } from "react";

import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { CampSettings, OnboardingStatus } from "./getting-started-checklist";

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children }: { children?: ReactNode }) => children ?? null,
}));

type GettingStartedChecklistComponent = typeof import("./getting-started-checklist").GettingStartedChecklist;

const INCOMPLETE_STATUS = {
  pay_dues: false,
  pay_rv_dues: false,
  owns_rv_shelter: false,
  has_shelter: false,
} satisfies OnboardingStatus;

const EMPTY_SETTINGS = {} satisfies CampSettings;

async function loadGettingStartedChecklist(marketplaceUrl?: string): Promise<GettingStartedChecklistComponent> {
  vi.resetModules();
  if (marketplaceUrl === undefined) {
    vi.stubEnv("NEXT_PUBLIC_MARKETPLACE_URL", "");
  } else {
    vi.stubEnv("NEXT_PUBLIC_MARKETPLACE_URL", marketplaceUrl);
  }
  return (await import("./getting-started-checklist")).GettingStartedChecklist;
}

describe("GettingStartedChecklist", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("does not render the marketplace suggestion when NEXT_PUBLIC_MARKETPLACE_URL is unset", async () => {
    const GettingStartedChecklist = await loadGettingStartedChecklist();

    render(<GettingStartedChecklist status={INCOMPLETE_STATUS} settings={EMPTY_SETTINGS} />);

    expect(screen.queryByText("Browse the Marketplace")).toBeNull();
    expect(screen.queryByRole("link", { name: "Browse" })).toBeNull();
  });

  it("renders the marketplace suggestion as an external link when NEXT_PUBLIC_MARKETPLACE_URL is set", async () => {
    const GettingStartedChecklist = await loadGettingStartedChecklist("https://marketplace.example.com");

    render(<GettingStartedChecklist status={INCOMPLETE_STATUS} settings={EMPTY_SETTINGS} />);

    expect(screen.getByText("Browse the Marketplace")).toBeDefined();
    const marketplaceLink = screen.getByRole("link", { name: "Browse" });
    expect(marketplaceLink.getAttribute("href")).toBe("https://marketplace.example.com");
    expect(marketplaceLink.getAttribute("target")).toBe("_blank");
    expect(marketplaceLink.getAttribute("rel")).toBe("noopener noreferrer");
  });
});
