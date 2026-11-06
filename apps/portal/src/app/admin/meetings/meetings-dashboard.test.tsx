import type { ReactNode } from "react";

import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

vi.mock("./load-meetings", () => ({
  loadAdminMeetings: vi.fn(),
  summarizeMeetings: vi.fn(() => ({ totalMeetings: 0, mandatoryCount: 0, totalRsvps: 0 })),
}));

vi.mock("@playaos/ui-kit", () => ({
  Card: ({ children }: { children?: ReactNode }) => children ?? null,
}));

vi.mock("./meeting-card", () => ({ MeetingCard: () => null }));
vi.mock("./actions", () => ({ deleteMeeting: vi.fn() }));

const { loadAdminMeetings } = await import("./load-meetings");
const { logError } = await import("@playa-os/portal-infra/errors/logger");
const { MeetingsDashboard } = await import("./meetings-dashboard");

function collectText(node: unknown): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join(" ");
  if (typeof node === "object") {
    const el = node as { props?: { children?: unknown } };
    return collectText(el.props?.children);
  }
  return "";
}

describe("MeetingsDashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the page usable when the list query throws", async () => {
    vi.mocked(loadAdminMeetings).mockRejectedValueOnce(new Error("destination stream closed early"));

    const tree = await MeetingsDashboard({ orgId: "org-1", scope: { year: 2026, eventId: null } });

    expect(collectText(tree)).toContain("Unable to load scheduled meetings");
    expect(logError).toHaveBeenCalledWith(expect.any(Error), { action: "admin.meetings.dashboard" });
  });
});
