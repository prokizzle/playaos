import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { RecordOriginResult } from "@/app/orgs/[orgId]/migration/origin-action";

import { originMessage, RECORD_ORIGIN_FAILED, RecordOriginSection } from "./record-origin-section";

const ORIGIN = "https://source-a.supabase.co";

describe("originMessage", () => {
  it.each<[RecordOriginResult, string]>([
    [
      { ok: true, outcome: "recorded", origin: ORIGIN },
      `Recorded ${ORIGIN} as this organization's source project. Imports and finalize can now check against it.`,
    ],
    [
      { ok: false, outcome: "origin_recorded", recorded: ORIGIN },
      `This organization's source project is already recorded as ${ORIGIN}. It is never changed. Nothing changed.`,
    ],
    [
      { ok: false, outcome: "nothing_imported" },
      "This organization has no imported rows yet. Its first import records the source project. Nothing changed.",
    ],
    [
      { ok: false, outcome: "source_project_mismatch", recorded: ORIGIN },
      `An imported year recorded ${ORIGIN} as its source project, not the one connected. Nothing changed. Connect ${ORIGIN}, then record it.`,
    ],
    [{ ok: false, outcome: "error", error: "Session expired." }, "Session expired."],
  ])("says what happened for %j", (result, message) => {
    expect(originMessage(result)).toBe(message);
  });
});

describe("RecordOriginSection", () => {
  it("records with the session handle, shows the outcome and reloads on success", async () => {
    const recordOrigin = vi.fn(async () => ({ ok: true as const, outcome: "recorded" as const, origin: ORIGIN }));
    const onRecorded = vi.fn();
    render(<RecordOriginSection sessionHandle="h-1" recordOrigin={recordOrigin} onRecorded={onRecorded} />);

    fireEvent.click(screen.getByRole("button", { name: "Record connected project as source" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(`Recorded ${ORIGIN}`));
    expect(recordOrigin).toHaveBeenCalledWith({ sessionHandle: "h-1" });
    expect(onRecorded).toHaveBeenCalledOnce();
  });

  it("shows a refusal without reloading, and a rejected request as a failure", async () => {
    const recordOrigin = vi
      .fn<() => Promise<RecordOriginResult>>()
      .mockResolvedValueOnce({ ok: false, outcome: "origin_recorded", recorded: ORIGIN })
      .mockRejectedValueOnce(new Error("network"));
    const onRecorded = vi.fn();
    render(<RecordOriginSection sessionHandle="h-1" recordOrigin={recordOrigin} onRecorded={onRecorded} />);
    const button = screen.getByRole("button", { name: "Record connected project as source" });

    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("never changed"));
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent(RECORD_ORIGIN_FAILED));
    expect(onRecorded).not.toHaveBeenCalled();
  });
});
