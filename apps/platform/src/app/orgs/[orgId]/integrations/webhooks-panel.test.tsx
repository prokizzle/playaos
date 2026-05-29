import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type WebhookEndpoint, WebhooksPanel } from "./webhooks-panel";

function makeActions(overrides: Record<string, unknown> = {}) {
  return {
    create: vi.fn().mockResolvedValue({
      success: true,
      endpoint: {
        id: "e1",
        url: "https://x.test/h",
        eventFilters: [],
        isActive: true,
        consecutiveFailures: 0,
        createdAt: null,
        lastDeliveryAt: null,
      },
      secret: "whsec_NEWLYCREATED",
    }),
    update: vi.fn().mockResolvedValue({ success: true }),
    rotate: vi.fn().mockResolvedValue({ success: true, secret: "whsec_ROTATED" }),
    remove: vi.fn().mockResolvedValue({ success: true }),
    listDeliveries: vi.fn().mockResolvedValue({ success: true, data: [] }),
    ...overrides,
  };
}

const endpoint: WebhookEndpoint = {
  id: "e1",
  url: "https://x.test/h",
  eventFilters: [],
  isActive: true,
  consecutiveFailures: 0,
  createdAt: null,
  lastDeliveryAt: null,
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("WebhooksPanel", () => {
  it("shows the signing secret exactly once after create", async () => {
    render(<WebhooksPanel actions={makeActions()} endpoints={[]} />);
    fireEvent.change(screen.getByLabelText(/endpoint url/i), { target: { value: "https://x.test/h" } });
    fireEvent.click(screen.getByRole("button", { name: /add endpoint/i }));
    await waitFor(() => expect(screen.getByText(/whsec_NEWLYCREATED/)).toBeInTheDocument());
    expect(screen.getByText(/shown once/i)).toBeInTheDocument();
  });

  it("surfaces a validation error for non-https URLs", async () => {
    const actions = makeActions({
      create: vi.fn().mockResolvedValue({ success: false, error: "Webhook URL must be https" }),
    });
    render(<WebhooksPanel actions={actions} endpoints={[]} />);
    fireEvent.change(screen.getByLabelText(/endpoint url/i), { target: { value: "http://x.test/h" } });
    fireEvent.click(screen.getByRole("button", { name: /add endpoint/i }));
    await waitFor(() => expect(screen.getByText(/must be https/i)).toBeInTheDocument());
  });

  it("edits an endpoint URL and active state through the update action", async () => {
    const actions = makeActions();
    render(<WebhooksPanel actions={actions} endpoints={[endpoint]} />);

    fireEvent.click(screen.getByRole("button", { name: /^edit$/i }));
    const urlInputs = screen.getAllByLabelText(/endpoint url/i);
    // [0] is the create form, [1] is the inline edit form.
    fireEvent.change(urlInputs[1], { target: { value: "https://x.test/updated" } });
    fireEvent.click(screen.getByLabelText("Active"));
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() =>
      expect(actions.update).toHaveBeenCalledWith({
        id: "e1",
        url: "https://x.test/updated",
        eventFilters: [],
        isActive: false,
      }),
    );
  });

  it("loads delivery history when the deliveries row is expanded", async () => {
    const actions = makeActions({
      listDeliveries: vi.fn().mockResolvedValue({
        success: true,
        data: [
          {
            id: "d1",
            eventType: "application.status_changed",
            status: "delivered",
            attempts: 1,
            lastError: null,
            createdAt: null,
            deliveredAt: null,
          },
        ],
      }),
    });
    render(<WebhooksPanel actions={actions} endpoints={[endpoint]} />);

    fireEvent.click(screen.getByRole("button", { name: /^deliveries$/i }));

    await waitFor(() => expect(actions.listDeliveries).toHaveBeenCalledWith("e1"));
    // The event type also appears as a create-form checkbox label, so scope to the deliveries cell.
    expect(await screen.findByText("application.status_changed", { selector: "td" })).toBeInTheDocument();
    expect(screen.getByText("delivered")).toBeInTheDocument();
  });

  it("requires confirmation before rotating a signing secret", async () => {
    const actions = makeActions();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(false);
    render(<WebhooksPanel actions={actions} endpoints={[endpoint]} />);

    fireEvent.click(screen.getByRole("button", { name: /rotate secret/i }));
    expect(confirmSpy).toHaveBeenCalled();
    expect(actions.rotate).not.toHaveBeenCalled();

    confirmSpy.mockReturnValue(true);
    fireEvent.click(screen.getByRole("button", { name: /rotate secret/i }));
    await waitFor(() => expect(actions.rotate).toHaveBeenCalledWith("e1"));
    expect(await screen.findByText(/whsec_ROTATED/)).toBeInTheDocument();
  });

  it("confirms before deleting an endpoint", async () => {
    const actions = makeActions();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<WebhooksPanel actions={actions} endpoints={[endpoint]} />);

    const row = screen.getByText("https://x.test/h").closest("tr") as HTMLElement;
    fireEvent.click(within(row).getByRole("button", { name: /delete/i }));

    expect(confirmSpy).toHaveBeenCalled();
    await waitFor(() => expect(actions.remove).toHaveBeenCalledWith("e1"));
  });
});
