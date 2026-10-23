import { describe, expect, it } from "vitest";

import { isTrackedResendEvent, RESEND_TRACKED_EVENTS, resendEventToEmailLogUpdate } from "./delivery-status";

describe("resendEventToEmailLogUpdate", () => {
  it("marks delivered", () => {
    expect(resendEventToEmailLogUpdate("email.delivered", "2026-08-05T00:00:00.000Z")).toEqual({
      status: "delivered",
    });
  });

  it("marks bounced with the bounce reason", () => {
    expect(
      resendEventToEmailLogUpdate("email.bounced", "2026-08-05T00:00:00.000Z", {
        bounceType: "Permanent",
        bounceSubType: "General",
      }),
    ).toEqual({ status: "bounced", error: "Permanent: General" });
  });

  it("falls back to a generic bounce reason when the payload omits detail", () => {
    expect(resendEventToEmailLogUpdate("email.bounced", "2026-08-05T00:00:00.000Z")).toEqual({
      status: "bounced",
      error: "bounce",
    });
  });

  it("marks complained", () => {
    expect(resendEventToEmailLogUpdate("email.complained", "2026-08-05T00:00:00.000Z")).toEqual({
      status: "complained",
      error: "complaint",
    });
  });

  it("timestamps opens and clicks without touching status", () => {
    const at = "2026-08-05T00:00:00.000Z";
    expect(resendEventToEmailLogUpdate("email.opened", at)).toEqual({ opened_at: at });
    expect(resendEventToEmailLogUpdate("email.clicked", at)).toEqual({ clicked_at: at });
  });

  it("returns null for events we do not track", () => {
    expect(resendEventToEmailLogUpdate("email.sent", "2026-08-05T00:00:00.000Z")).toBeNull();
    expect(resendEventToEmailLogUpdate("email.received", "2026-08-05T00:00:00.000Z")).toBeNull();
  });

  it("never regresses a delivered row back to sent", () => {
    // email.sent can arrive after email.delivered — Svix does not guarantee order.
    // Treating it as an update would walk the row backwards, so it is untracked.
    expect(RESEND_TRACKED_EVENTS).not.toContain("email.sent");
  });
});

describe("isTrackedResendEvent", () => {
  it("accepts the tracked set", () => {
    for (const event of RESEND_TRACKED_EVENTS) {
      expect(isTrackedResendEvent(event)).toBe(true);
    }
  });

  it("rejects anything else", () => {
    expect(isTrackedResendEvent("email.sent")).toBe(false);
    expect(isTrackedResendEvent("nonsense")).toBe(false);
  });
});
