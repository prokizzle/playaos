// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRefresh } = vi.hoisted(() => ({ mockRefresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));

import { EventLifecycleActions } from "./event-lifecycle-actions";

const EVENT_ID = "22222222-2222-4222-8222-222222222222";

function renderActions(canPublish: boolean, canArchive: boolean) {
  const actions = {
    publish: vi.fn().mockResolvedValue({ success: true, data: { id: EVENT_ID, status: "published" } }),
    archive: vi.fn().mockResolvedValue({ success: true, data: { id: EVENT_ID, status: "archived" } }),
  };
  const view = render(
    <EventLifecycleActions actions={actions} canArchive={canArchive} canPublish={canPublish} eventId={EVENT_ID} />,
  );
  return { actions, view };
}

describe("EventLifecycleActions", () => {
  beforeEach(() => mockRefresh.mockReset());

  it("shows only the transitions the server allowed", () => {
    renderActions(false, true);

    expect(screen.queryByRole("button", { name: "Publish event" })).toBeNull();
    expect(screen.getByRole("button", { name: "Archive event" })).toBeTruthy();
  });

  it("renders nothing for an archived event", () => {
    const { view } = renderActions(false, false);

    expect(view.container.innerHTML).toBe("");
  });

  it("publishes the rendered event and refreshes", async () => {
    const { actions } = renderActions(true, true);

    fireEvent.click(screen.getByRole("button", { name: "Publish event" }));

    await waitFor(() => expect(actions.publish).toHaveBeenCalledWith(EVENT_ID));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  });

  it("asks for confirmation before archiving", async () => {
    const { actions } = renderActions(true, true);

    fireEvent.click(screen.getByRole("button", { name: "Archive event" }));
    expect(actions.archive).not.toHaveBeenCalled();
    expect(screen.getByText(/cannot be reopened/)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Confirm archive" }));
    await waitFor(() => expect(actions.archive).toHaveBeenCalledWith(EVENT_ID));
  });

  it("shows a refused transition's error", async () => {
    const { actions } = renderActions(true, false);
    actions.publish.mockResolvedValue({
      success: false,
      code: "VALIDATION",
      error: "Published events need dates and a timezone",
    });

    fireEvent.click(screen.getByRole("button", { name: "Publish event" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Published events need dates and a timezone");
    expect(mockRefresh).not.toHaveBeenCalled();
  });
});
