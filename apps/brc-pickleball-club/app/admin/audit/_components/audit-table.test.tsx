// @vitest-environment jsdom
import { setImmediate as nextSchedulerTurn } from "node:timers/promises";
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { AuditTable } from "./audit-table";
afterEach(async () => {
  await act(async () => {
    cleanup();
    await nextSchedulerTurn();
  });
});
it("shows the canonical target status without inventing an unavailable prior status", () => {
  render(
    <AuditTable
      events={[
        {
          id: "event",
          applicationId: "application",
          actorId: null,
          actorName: "Admin",
          type: "status_change",
          timestamp: "2031-08-20T12:00:00Z",
          timestampMs: Date.parse("2031-08-20T12:00:00Z"),
          applicantName: "Applicant",
          metadata: { status: "approved" },
        },
      ]}
    />,
  );
  expect(screen.getByText("Changed to Approved")).toBeTruthy();
  expect(screen.queryByText("— → —")).toBeNull();
});
