import { describe, expect, it } from "vitest";

import { type DispositionedNavItem, navForBackend } from "./nav";

const items: DispositionedNavItem[] = [
  { href: "/member/dashboard" },
  { href: "/member/payments", playaos: { linkOut: "/member/payments" } },
  { href: "/member/pack-organizer", playaos: "hide" },
  { href: "https://camp-list.example.com", external: true },
];

describe("navForBackend", () => {
  it("leaves the nav unchanged on legacy", () => {
    expect(navForBackend(items, null)).toEqual(items);
  });

  it("hides and links out under playaos", () => {
    expect(navForBackend(items, "https://wafflecamp.playaos.app")).toEqual([
      { href: "/member/dashboard" },
      {
        href: "https://wafflecamp.playaos.app/member/payments",
        external: true,
        playaos: { linkOut: "/member/payments" },
      },
      { href: "https://camp-list.example.com", external: true },
    ]);
  });
});
