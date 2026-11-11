// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ rows: [] as unknown[][], actions: vi.fn(), composer: vi.fn() }));

// Each dbAdmin.select(...) chain resolves the next queued result at .limit().
vi.mock("@playa-os/db/client", () => {
  const chain = (): Record<string, unknown> => {
    const c: Record<string, unknown> = {};
    for (const m of ["from", "leftJoin", "where", "orderBy"]) c[m] = () => c;
    c.limit = () => Promise.resolve(h.rows.shift() ?? []);
    return c;
  };
  return { dbAdmin: { select: () => chain() } };
});
vi.mock("@playa-os/portal-auth/context", () => ({
  requireOrgContext: vi.fn().mockResolvedValue({ orgId: "org-1", profileId: "admin-1", role: "admin" }),
}));
vi.mock("@/lib/event-features", () => ({ requireEventFeatureInScope: vi.fn().mockResolvedValue(undefined) }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("../actions", () => ({
  getAdminUsers: vi.fn().mockResolvedValue([]),
  getActiveInterviewerCount: vi.fn().mockResolvedValue(1),
  getActiveInterviewers: vi.fn().mockResolvedValue([]),
}));
vi.mock("../message-actions", () => ({
  getApplicationActivity: vi.fn().mockResolvedValue([]),
  sendApplicationMessage: vi.fn(),
}));
vi.mock("./activity-feed-wrapper", () => ({ ActivityFeedWrapper: () => null }));
vi.mock("@playa-os/portal-ui/admin/interview-instructions-panel", () => ({ InterviewInstructionsPanel: () => null }));
vi.mock("@/components/admin/application-socials", () => ({ ApplicationSocials: () => null }));
vi.mock("./application-actions", () => ({
  ApplicationActions: (props: { readOnly?: boolean }) => {
    h.actions(props);
    return null;
  },
}));
vi.mock("./message-composer", () => ({
  MessageComposer: () => {
    h.composer();
    return <p>message composer</p>;
  },
}));

import ApplicationDetailPage from "./page";

function queueApplication(eventId: string | null, eventStatus: string | null) {
  h.rows = [
    [
      {
        application: { id: "app-1", status: "interviewed", eventId, createdAt: "2031-01-01T00:00:00Z" },
        profile: { id: "p-1", name: "Applicant", email: "a@example.com", phone: null },
        referredBy: { id: null, name: null },
        eventStatus,
      },
    ],
    [],
  ];
}

const renderPage = async () => render(await ApplicationDetailPage({ params: Promise.resolve({ id: "app-1" }) }));

describe("admin application detail on an archived event (playa-0i3qp.11.2.63)", () => {
  beforeEach(() => {
    h.actions.mockReset();
    h.composer.mockReset();
  });
  afterEach(cleanup);

  it("shows the read-only badge, passes readOnly and hides the composer", async () => {
    queueApplication("event-1", "archived");
    await renderPage();
    expect(screen.getByText("Archived · read-only")).toBeTruthy();
    expect(h.actions).toHaveBeenCalledWith(expect.objectContaining({ readOnly: true }));
    expect(h.composer).not.toHaveBeenCalled();
  });

  it.each([
    ["an active event", "event-1", "active"],
    ["an annual application", null, null],
  ])("stays writable for %s", async (_label, eventId, eventStatus) => {
    queueApplication(eventId, eventStatus);
    await renderPage();
    expect(screen.queryByText("Archived · read-only")).toBeNull();
    expect(h.actions).toHaveBeenCalledWith(expect.objectContaining({ readOnly: false }));
    expect(screen.getByText("message composer")).toBeTruthy();
  });
});
