import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildGivebutterDonateUrl, GivebutterDonateButton } from "./GivebutterDonateButton.js";

describe("buildGivebutterDonateUrl", () => {
  it("appends utm_source and playaos_member", () => {
    const url = new URL(buildGivebutterDonateUrl("https://givebutter.com/abc", "profile-1"));
    expect(url.searchParams.get("utm_source")).toBe("playaos");
    expect(url.searchParams.get("playaos_member")).toBe("profile-1");
  });

  it("omits playaos_member when no profileId is given", () => {
    const url = new URL(buildGivebutterDonateUrl("https://givebutter.com/abc"));
    expect(url.searchParams.get("utm_source")).toBe("playaos");
    expect(url.searchParams.has("playaos_member")).toBe(false);
  });

  it("preserves existing query params", () => {
    const url = new URL(buildGivebutterDonateUrl("https://givebutter.com/abc?ref=x", "profile-1"));
    expect(url.searchParams.get("ref")).toBe("x");
    expect(url.searchParams.get("utm_source")).toBe("playaos");
  });

  it("resolves a relative campaignUrl against the origin instead of throwing", () => {
    const result = buildGivebutterDonateUrl("/donate", "profile-1");
    const url = new URL(result);
    expect(url.pathname).toBe("/donate");
    expect(url.searchParams.get("utm_source")).toBe("playaos");
    expect(url.searchParams.get("playaos_member")).toBe("profile-1");
  });
});

describe("GivebutterDonateButton", () => {
  afterEach(() => vi.restoreAllMocks());

  it("opens the donate URL in a popup tagged with the donor profile and fires onOpen", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const onOpen = vi.fn();
    render(
      <GivebutterDonateButton campaignUrl="https://givebutter.com/abc" profileId="profile-9" onOpen={onOpen}>
        Give
      </GivebutterDonateButton>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Give" }));

    expect(open).toHaveBeenCalledTimes(1);
    const calledUrl = open.mock.calls[0]?.[0] as string;
    expect(calledUrl).toContain("utm_source=playaos");
    expect(calledUrl).toContain("playaos_member=profile-9");
    expect(open.mock.calls[0]?.[2]).toContain("noopener");
    expect(onOpen).toHaveBeenCalledWith(calledUrl);
  });

  it("defaults the label to Donate", () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    render(<GivebutterDonateButton campaignUrl="https://givebutter.com/abc" />);
    expect(screen.getByRole("button", { name: "Donate" })).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
  });
});
