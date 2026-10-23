import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { MatchCandidatesModal } from "./MatchCandidatesModal";

const row = {
  id: "wh-1",
  provider: "givebutter",
  event_type: "transaction.succeeded",
  processing_status: "failed" as const,
  error_message: "Webhook processing failed",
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

const candidates = [
  {
    id: "p1",
    name: "Theo Sadowski",
    email: "theo.sadowski@example.com",
    phone: "+13105550182",
    status: "active",
    signals: { name: "exact" as const, phone: "none" as const },
    score: 10,
  },
];

describe("MatchCandidatesModal", () => {
  it("renders payload summary fields", async () => {
    const rankCandidates = vi.fn().mockResolvedValue(candidates);
    render(
      <MatchCandidatesModal row={row} onClose={vi.fn()} actions={{ matchFailedWebhook: vi.fn(), rankCandidates }} />,
    );
    expect(await screen.findByText("Theo Sadowski")).toBeInTheDocument();
    expect(screen.getByText("payer.jsmith@example.com")).toBeInTheDocument();
    expect(screen.getByText(/\$200/)).toBeInTheDocument();
    expect(screen.getByText("Webhook processing failed")).toBeInTheDocument();
  });

  it("disables submit until a candidate is selected", async () => {
    const rankCandidates = vi.fn().mockResolvedValue(candidates);
    render(
      <MatchCandidatesModal row={row} onClose={vi.fn()} actions={{ matchFailedWebhook: vi.fn(), rankCandidates }} />,
    );
    const submit = await screen.findByRole("button", { name: /match & replay/i });
    expect(submit).toBeDisabled();
    await userEvent.click(await screen.findByLabelText(/Theo Sadowski/));
    expect(submit).toBeEnabled();
  });

  it("submits with the chosen candidate's profileId", async () => {
    const rankCandidates = vi.fn().mockResolvedValue(candidates);
    const matchFailedWebhook = vi.fn().mockResolvedValue({ success: true });
    const onClose = vi.fn();
    render(<MatchCandidatesModal row={row} onClose={onClose} actions={{ matchFailedWebhook, rankCandidates }} />);
    await screen.findByLabelText(/Theo Sadowski/);
    await userEvent.click(screen.getByLabelText(/Theo Sadowski/));
    await userEvent.click(screen.getByRole("button", { name: /match & replay/i }));
    await waitFor(() => {
      expect(matchFailedWebhook).toHaveBeenCalledWith("wh-1", {
        kind: "candidate",
        profileId: "p1",
      });
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("submits with the free-text email when no candidate is selected", async () => {
    const rankCandidates = vi.fn().mockResolvedValue([]);
    const matchFailedWebhook = vi.fn().mockResolvedValue({ success: true });
    render(<MatchCandidatesModal row={row} onClose={vi.fn()} actions={{ matchFailedWebhook, rankCandidates }} />);
    const input = await screen.findByLabelText(/enter email directly/i);
    await userEvent.type(input, "theo.sadowski@example.com");
    await userEvent.click(screen.getByRole("button", { name: /match & replay/i }));
    await waitFor(() => {
      expect(matchFailedWebhook).toHaveBeenCalledWith("wh-1", {
        kind: "email",
        email: "theo.sadowski@example.com",
      });
    });
  });

  it("shows error text when the action fails", async () => {
    const rankCandidates = vi.fn().mockResolvedValue(candidates);
    const matchFailedWebhook = vi.fn().mockResolvedValue({ success: false, error: "Profile not found" });
    render(<MatchCandidatesModal row={row} onClose={vi.fn()} actions={{ matchFailedWebhook, rankCandidates }} />);
    await screen.findByLabelText(/Theo Sadowski/);
    await userEvent.click(screen.getByLabelText(/Theo Sadowski/));
    await userEvent.click(screen.getByRole("button", { name: /match & replay/i }));
    expect(await screen.findByText(/Profile not found/)).toBeInTheDocument();
  });
});
