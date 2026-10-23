import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const history = vi.hoisted(() => vi.fn());
vi.mock("@/lib/playaos/request", () => ({
  requirePlayaosAdmin: async () => ({ communications: { getHistory: history } }),
}));

import EmailHistoryPage from "./page";

describe("broadcast history", () => {
  it("shows an uncertain queued broadcast without counting its audience as sent", async () => {
    history.mockResolvedValue({
      broadcasts: [
        { id: "job", subject: "Update", recipient_count: 42, sent_at: null, preparation_status: "uncertain" },
      ],
      senderMap: new Map(),
    });
    const view = render(await EmailHistoryPage());
    expect(screen.getAllByText("Needs confirmation")).toHaveLength(2);
    expect(screen.getAllByText("Needs confirmation")[0]).toHaveClass("sm:hidden");
    expect(screen.getByText("42")).toBeInTheDocument();
    const sent = screen.getByText("Total Sent").parentElement;
    expect(sent).toHaveTextContent("0");
    view.unmount();
  });
});
