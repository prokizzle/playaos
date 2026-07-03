import { describe, expect, it } from "vitest";
import { isFromAccount, mapEvent, statusPriority } from "./map";
import type { SesEvent } from "./parse";

const ev = (o: Partial<SesEvent>): SesEvent => ({ eventType: "X", mail: { messageId: "m" }, ...o } as SesEvent);

describe("statusPriority", () => {
  it("orders terminal above delivered above deferred above sent", () => {
    expect(statusPriority("bounced")).toBe(5);
    expect(statusPriority("complained")).toBe(5);
    expect(statusPriority("rejected")).toBe(5);
    expect(statusPriority("delivered")).toBe(3);
    expect(statusPriority("deferred")).toBe(2);
    expect(statusPriority("sent")).toBe(1);
  });
});

describe("mapEvent", () => {
  it("Delivery → delivered (priority 3)", () => {
    const m = mapEvent(ev({ eventType: "Delivery", delivery: { timestamp: "t" } }));
    expect(m).toMatchObject({ status: "delivered", priority: 3, deliveredAt: "t", suppress: false });
  });
  it("Permanent bounce → bounced + suppress + recipients", () => {
    const m = mapEvent(ev({ eventType: "Bounce", bounce: { bounceType: "Permanent", timestamp: "t", bouncedRecipients: [{ emailAddress: "a@b.com" }] } }));
    expect(m).toMatchObject({ status: "bounced", priority: 5, bounceType: "Permanent", suppress: true, recipients: ["a@b.com"] });
  });
  it("Transient bounce → deferred, no suppress", () => {
    const m = mapEvent(ev({ eventType: "Bounce", bounce: { bounceType: "Transient", timestamp: "t", bouncedRecipients: [{ emailAddress: "a@b.com" }] } }));
    expect(m).toMatchObject({ status: "deferred", priority: 2, suppress: false });
  });
  it("Undetermined bounce → deferred, no suppress", () => {
    const m = mapEvent(ev({ eventType: "Bounce", bounce: { bounceType: "Undetermined", timestamp: "t", bouncedRecipients: [{ emailAddress: "a@b.com" }] } }));
    expect(m).toMatchObject({ status: "deferred", priority: 2, suppress: false });
  });
  it("Complaint → complained + suppress", () => {
    const m = mapEvent(ev({ eventType: "Complaint", complaint: { timestamp: "t", complainedRecipients: [{ emailAddress: "c@d.com" }] } }));
    expect(m).toMatchObject({ status: "complained", priority: 5, suppress: true, recipients: ["c@d.com"] });
  });
  it("filters out recipients missing emailAddress (untrusted event body)", () => {
    const m = mapEvent(
      ev({
        eventType: "Bounce",
        bounce: {
          bounceType: "Permanent",
          timestamp: "t",
          bouncedRecipients: [{ emailAddress: "a@b.com" }, {} as { emailAddress: string }, { emailAddress: "" }],
        },
      }),
    );
    expect(m.recipients).toEqual(["a@b.com"]);
  });
  it("Reject → rejected", () => {
    expect(mapEvent(ev({ eventType: "Reject" }))).toMatchObject({ status: "rejected", priority: 5 });
  });
  it("unknown event → status null (ack + ignore)", () => {
    expect(mapEvent(ev({ eventType: "Open" })).status).toBeNull();
  });
});

describe("isFromAccount", () => {
  it("passes when account matches or expected is empty", () => {
    expect(isFromAccount(ev({ mail: { messageId: "m", sendingAccountId: "123" } }), "123")).toBe(true);
    expect(isFromAccount(ev({}), "")).toBe(true);
  });
  it("fails on mismatch", () => {
    expect(isFromAccount(ev({ mail: { messageId: "m", sendingAccountId: "999" } }), "123")).toBe(false);
  });
  it("fails when sendingAccountId is absent and an id is expected", () => {
    expect(isFromAccount(ev({ mail: { messageId: "m" } }), "123")).toBe(false);
  });
});
