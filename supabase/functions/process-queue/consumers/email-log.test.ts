import { describe, expect, it } from "vitest";
import { buildEmailLogRow } from "./email-log";

describe("buildEmailLogRow", () => {
  const base = { to: "a@b.com", subject: "Hi", emailType: "welcome", from: "x", orgId: "org-1" };

  it("maps payload + ses message id to a snake_case row", () => {
    const row = buildEmailLogRow(
      { ...base, memberId: "m-1", broadcastId: "b-1" },
      { sesMessageId: "ses-123", providerMessageId: null },
    );
    expect(row).toEqual({
      org_id: "org-1", user_id: "m-1", email_type: "welcome",
      subject: "Hi", broadcast_id: "b-1", ses_message_id: "ses-123", provider_message_id: null, status: "sent",
    });
  });

  it("maps payload + resend message id to a snake_case row", () => {
    const row = buildEmailLogRow(
      { ...base, memberId: "m-1", broadcastId: "b-1" },
      { sesMessageId: null, providerMessageId: "resend-123" },
    );
    expect(row.ses_message_id).toBeNull();
    expect(row.provider_message_id).toBe("resend-123");
  });

  it("nulls optional fields and message ids (unattributable send)", () => {
    const row = buildEmailLogRow(base, { sesMessageId: null, providerMessageId: null });
    expect(row.user_id).toBeNull();
    expect(row.broadcast_id).toBeNull();
    expect(row.ses_message_id).toBeNull();
    expect(row.provider_message_id).toBeNull();
    expect(row.status).toBe("sent");
  });
});
