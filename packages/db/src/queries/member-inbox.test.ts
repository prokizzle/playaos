import { beforeEach, expect, it, vi } from "vitest";

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));
vi.mock("../client", () => ({ dbAdmin: { execute } }));

import { getMemberInbox } from "./member-inbox";

beforeEach(() => execute.mockReset());

it.each([
  ["/member/shifts", { link: "/member/shifts" }],
  ["/", { link: "/" }],
  ["javascript:alert(1)", null],
  ["https://evil.example", null],
  ["//evil.example", null],
  ["/\\evil.example", null],
  ["member/shifts", null],
  ["", null],
  [null, null],
])("only exposes same-site absolute inbox links: %s", async (link, expected) => {
  execute.mockResolvedValue([
    { notifications: [{ id: "notice", data: link === null ? null : { link } }], total: 1, unreadCount: 1 },
  ]);
  const result = await getMemberInbox("org", "profile");
  expect(result.notifications[0].data).toEqual(expected);
  expect(result.total).toBe(1);
  expect(result.unreadCount).toBe(1);
});
