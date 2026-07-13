import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GivebutterPanel } from "./givebutter-panel";

const baseInitial = {
  connected: false,
  isActive: false,
  apiKeyLast4: "",
  widgetAccountId: null,
  webhookSecretSet: false,
  webhookUrl: "https://brc.playaos.app/api/webhooks/givebutter",
};

function makeActions() {
  return {
    save: vi.fn().mockResolvedValue({ success: true }),
    setActive: vi.fn().mockResolvedValue({ success: true }),
    disconnect: vi.fn().mockResolvedValue({ success: true }),
  };
}

describe("GivebutterPanel", () => {
  it("renders the webhook URL and disables submit until the api key is filled", () => {
    render(<GivebutterPanel actions={makeActions()} initial={baseInitial} />);
    expect(screen.getByText(baseInitial.webhookUrl)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /connect givebutter/i })).toBeDisabled();
    expect(screen.queryByLabelText(/webhook signing secret/i)).not.toBeInTheDocument();
  });

  it("masks credentials when connected (shows last4 + secret set, never raw)", () => {
    render(
      <GivebutterPanel
        actions={makeActions()}
        initial={{ ...baseInitial, connected: true, isActive: true, apiKeyLast4: "1234", webhookSecretSet: true }}
      />,
    );
    expect(screen.getByText(/••••1234/)).toBeInTheDocument();
    expect(screen.getByText(/webhook secret set/i)).toBeInTheDocument();
  });

  it("calls save with the entered api key and widget account id", async () => {
    const actions = makeActions();
    render(<GivebutterPanel actions={actions} initial={baseInitial} />);
    fireEvent.change(screen.getByLabelText(/givebutter api key/i), { target: { value: "k-1" } });
    fireEvent.change(screen.getByLabelText(/widget account id/i), { target: { value: "acct-1" } });
    fireEvent.click(screen.getByRole("button", { name: /connect givebutter/i }));
    await waitFor(() => expect(actions.save).toHaveBeenCalledWith({ apiKey: "k-1", widgetAccountId: "acct-1" }));
  });
});
