import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { NotificationComposer } from "./notification-composer";

afterEach(() => vi.restoreAllMocks());
describe("notification dispatch result", () => {
  it.each([
    { queued: true, message: "Notification queued for 3 recipients" },
    { queued: false, message: "Notification sent to 3 recipients" },
  ])("shows delivery state accurately: $queued", async ({ queued, message }) => {
    Object.defineProperty(HTMLDialogElement.prototype, "showModal", { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLDialogElement.prototype, "close", { configurable: true, value: vi.fn() });
    const sendPushNotification = vi.fn().mockResolvedValue({ success: true, data: { sent: 3, queued } });
    render(<NotificationComposer actions={{ sendPushNotification }} history={[]} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Meeting" } });
    fireEvent.change(screen.getByLabelText("Message"), { target: { value: "Tonight" } });
    fireEvent.click(screen.getByText("Send Notification"));
    fireEvent.click(screen.getByText("Confirm & Send"));
    expect(await screen.findByText(message)).toBeInTheDocument();
  });
});
