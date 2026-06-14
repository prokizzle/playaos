import { describe, expect, it, vi } from "vitest";

const sendEmail = vi.hoisted(() => vi.fn());

vi.mock("../email/client", () => ({ sendEmail }));

import { sendAnnouncementEmails } from "./delivery";

describe("sendAnnouncementEmails", () => {
  it("returns the count of successful sends", async () => {
    sendEmail.mockResolvedValueOnce({ success: true }).mockResolvedValueOnce({ success: false });

    await expect(
      sendAnnouncementEmails({
        orgId: "org-1",
        subject: "Update",
        body: "Hello",
        recipients: [
          { id: "p1", name: "Ada", firstName: "Ada", email: "ada@example.com" },
          { id: "p2", name: null, firstName: "", email: "grace@example.com" },
        ],
      }),
    ).resolves.toBe(1);

    expect(sendEmail).toHaveBeenCalledTimes(2);
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ memberId: "p1", orgId: "org-1" }));
  });
});
