// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { mockHeaders } = vi.hoisted(() => ({ mockHeaders: vi.fn() }));

vi.mock("next/headers", () => ({ headers: mockHeaders }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const { default: MemberSettingsPage } = await import("./page");

describe("member settings index redirect (Copilot r4558852227)", () => {
  it("keeps a link's year on the way to the Account pane", async () => {
    mockHeaders.mockResolvedValue(
      new Headers({ "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "url" }),
    );

    await expect(MemberSettingsPage()).rejects.toThrow("REDIRECT:/member/settings/account?year=2026");
  });
});
