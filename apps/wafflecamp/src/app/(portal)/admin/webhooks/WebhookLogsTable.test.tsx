import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { WebhookLogsTable, type WebhookLogsTableActions } from "./WebhookLogsTable";

const baseRow = {
  id: "wh-1",
  provider: "givebutter",
  event_type: "transaction.succeeded",
  processing_status: "failed" as const,
  error_message: "Profile not found for payer: payer.jsmith@example.com",
  created_at: new Date(Date.now() - 23 * 60 * 60 * 1000).toISOString(),
  processed_at: null,
  payload: {
    data: {
      first_name: "Theo",
      last_name: "Sadowski",
      email: "payer.jsmith@example.com",
      phone: "+18185550147",
      amount: 200,
    },
  },
};

describe("WebhookLogsTable", () => {
  let actions: WebhookLogsTableActions;

  beforeEach(() => {
    actions = {
      retryWebhook: vi.fn(),
      retryAllFailed: vi.fn(),
      matchFailedWebhook: vi.fn(),
      rankCandidates: vi.fn(),
    };
  });

  it("shows queued replay counts after retrying all failed webhooks", async () => {
    vi.mocked(actions.retryAllFailed).mockResolvedValue({ success: true, data: { queued: 2, failed: 0 } });

    render(<WebhookLogsTable logs={[baseRow]} failedCount={2} actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: "Retry All Failed" }));

    expect(await screen.findByText(/Queued/)).toHaveTextContent("Queued 2 for replay");
    expect(actions.retryAllFailed).toHaveBeenCalledTimes(1);
  });

  it("shows enqueue failures in the bulk result", async () => {
    vi.mocked(actions.retryAllFailed).mockResolvedValue({ success: true, data: { queued: 1, failed: 1 } });

    render(<WebhookLogsTable logs={[baseRow]} failedCount={2} actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: "Retry All Failed" }));

    expect(await screen.findByText(/failed to enqueue/)).toHaveTextContent("Queued 1 for replay; 1 failed to enqueue");
  });

  it("renders payer/email/amount columns from a Givebutter payload", () => {
    render(<WebhookLogsTable logs={[baseRow]} failedCount={1} actions={actions} />);
    expect(screen.getByText("Theo Sadowski")).toBeInTheDocument();
    expect(screen.getByText("payer.jsmith@example.com")).toBeInTheDocument();
    expect(screen.getByText("$200.00")).toBeInTheDocument();
  });

  it("shows Match button only on failed rows", () => {
    render(
      <WebhookLogsTable
        logs={[{ ...baseRow }, { ...baseRow, id: "ok-id", processing_status: "processed" as const }]}
        failedCount={1}
        actions={actions}
      />,
    );
    const matchButtons = screen.getAllByRole("button", { name: /match/i });
    expect(matchButtons).toHaveLength(1);
  });

  it("renders em-dash for unknown payload shapes", () => {
    render(
      <WebhookLogsTable
        logs={[{ ...baseRow, provider: "stripe", payload: { foo: "bar" } }]}
        failedCount={1}
        actions={actions}
      />,
    );
    // Payer cell falls back to em-dash for unknown providers
    expect(screen.getAllByText("—").length).toBeGreaterThan(0);
  });
});
