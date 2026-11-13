// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { mockHeaders } = vi.hoisted(() => ({ mockHeaders: vi.fn() }));

vi.mock("next/headers", () => ({ headers: mockHeaders }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));

const { default: MemberHome } = await import("./page");

const EVENT_ID = "7b0c3f1e-2d4a-4c8b-9e6f-1a2b3c4d5e6f";

// The headers portal middleware forwards for each query on /member (parseUrlEventSelection).
describe("member root redirect (playa-0i3qp.11.124, Copilot r4558693588)", () => {
  it.each([
    [
      "an eventId",
      { "x-playaos-event-id": EVENT_ID, "x-playaos-event-context-source": "url" },
      `/member/dashboard?eventId=${EVENT_ID}`,
    ],
    [
      "a year",
      { "x-playaos-selected-year": "2026", "x-playaos-event-context-source": "url" },
      "/member/dashboard?year=2026",
    ],
    ["an explicit clear", { "x-playaos-event-context-source": "url" }, "/member/dashboard?eventId="],
    ["no selection", {}, "/member/dashboard"],
    [
      "a malformed or repeated selection",
      { "x-playaos-event-id": "00000000-0000-0000-0000-000000000000", "x-playaos-event-context-source": "url" },
      "/member/dashboard",
    ],
  ])("carries %s to the dashboard", async (_label, forwarded, target) => {
    mockHeaders.mockResolvedValue(new Headers(forwarded));

    await expect(MemberHome()).rejects.toThrow(`REDIRECT:${target}`);
  });
});
