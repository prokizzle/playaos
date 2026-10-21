import type { EmailType } from "@playa-os/portal-data/contracts/emails";
import { afterEach, describe, expect, it, vi } from "vitest";

const insertValues = vi.fn().mockResolvedValue(undefined);
const insert = vi.fn().mockReturnValue({ values: insertValues });
const suppressAddress = vi.fn().mockResolvedValue(undefined);

vi.mock("@playa-os/db/client", () => ({ dbAdmin: { insert: (...args: unknown[]) => insert(...args) } }));
vi.mock("@playa-os/db/schema", () => ({ emailRetries: {} }));
vi.mock("react-email", () => ({ render: vi.fn().mockResolvedValue("<html>Hi</html>") }));
vi.mock("./suppression", () => ({ suppressAddress: (...args: unknown[]) => suppressAddress(...args) }));

import { enqueueEmailRetry } from "./retry-enqueue";

const base = {
  orgId: "org-1",
  to: "member@example.com",
  subject: "Hello",
  emailType: "member_approved" as EmailType,
  react: {} as React.ReactElement,
};

afterEach(() => vi.clearAllMocks());

describe("enqueueEmailRetry", () => {
  it("inserts a pending retry row with the rendered HTML for a transient failure", async () => {
    await enqueueEmailRetry({ ...base, replyTo: "reply-123@inbound.example.com", smtpMessage: "connection timeout" });
    expect(suppressAddress).not.toHaveBeenCalled();
    expect(insert).toHaveBeenCalledTimes(1);
    const values = insertValues.mock.calls[0][0];
    expect(values).toMatchObject({
      orgId: "org-1",
      recipientAddress: "member@example.com",
      replyTo: "reply-123@inbound.example.com",
      subject: "Hello",
      html: "<html>Hi</html>",
      emailType: "member_approved",
      status: "pending",
      retryCount: 0,
    });
    expect(values.nextRetryAt).toBeTruthy();
  });

  it("suppresses the address and does not enqueue for a permanent (complaint) failure", async () => {
    await enqueueEmailRetry({ ...base, smtpCode: 550, smtpMessage: "spam report received" });
    expect(suppressAddress).toHaveBeenCalledWith("member@example.com", "org-1", "complaint");
    expect(insert).not.toHaveBeenCalled();
  });

  it("suppresses (hard_bounce) for a generic permanent 5xx failure", async () => {
    await enqueueEmailRetry({ ...base, smtpCode: 550, smtpMessage: "mailbox does not exist" });
    expect(suppressAddress).toHaveBeenCalledWith("member@example.com", "org-1", "hard_bounce");
    expect(insert).not.toHaveBeenCalled();
  });

  it("does nothing when there is no content to store", async () => {
    await enqueueEmailRetry({ orgId: "org-1", to: "x@y.io", subject: "s", emailType: "member_approved" as EmailType });
    expect(insert).not.toHaveBeenCalled();
    expect(suppressAddress).not.toHaveBeenCalled();
  });
});
