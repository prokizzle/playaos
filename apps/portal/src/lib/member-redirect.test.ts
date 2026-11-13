// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockHeaders } = vi.hoisted(() => ({ mockHeaders: vi.fn() }));

vi.mock("next/headers", () => ({ headers: mockHeaders }));
vi.mock("next/navigation", () => ({
  redirect: (url: string) => {
    throw new Error(`REDIRECT:${url}`);
  },
}));

const { memberRedirectTarget, readForwardedUrlEventSelection, redirectWithinMember } = await import(
  "./member-redirect"
);

const EVENT_ID = "7b0c3f1e-2d4a-4c8b-9e6f-1a2b3c4d5e6f";
const SENTINEL = "00000000-0000-0000-0000-000000000000";
const forward = (values: Record<string, string>) => mockHeaders.mockResolvedValue(new Headers(values));

beforeEach(() => {
  mockHeaders.mockReset();
});

describe("member redirect target (playa-0i3qp.11.124, Copilot r4558852227)", () => {
  it.each([
    [
      "a URL event",
      { "x-playaos-event-id": EVENT_ID, "x-playaos-event-context-source": "url" },
      `/member/dashboard?eventId=${EVENT_ID}`,
    ],
    [
      "a URL year",
      { "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "url" },
      "/member/dashboard?year=2026",
    ],
    ["an explicit clear", { "x-playaos-event-context-source": "url" }, "/member/dashboard?eventId="],
    [
      "a malformed selection (the not-found sentinel)",
      { "x-playaos-event-id": SENTINEL, "x-playaos-event-context-source": "url" },
      "/member/dashboard",
    ],
    [
      "a remembered event",
      { "x-playaos-event-id": EVENT_ID, "x-playaos-event-context-source": "preference" },
      "/member/dashboard",
    ],
    [
      "a remembered year",
      { "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "preference" },
      "/member/dashboard",
    ],
    ["no selection", {}, "/member/dashboard"],
  ])("carries %s", async (_label, values, target) => {
    forward(values);

    expect(await memberRedirectTarget("/member/dashboard")).toBe(target);
  });

  it("reads the sentinel as a malformed selection, not an event", async () => {
    forward({ "x-playaos-event-id": SENTINEL, "x-playaos-event-context-source": "url" });

    expect(await readForwardedUrlEventSelection()).toEqual({ kind: "invalid" });
  });

  it("redirects to the target", async () => {
    forward({ "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "url" });

    await expect(redirectWithinMember("/member/profile")).rejects.toThrow("REDIRECT:/member/profile?year=2026");
  });
});
