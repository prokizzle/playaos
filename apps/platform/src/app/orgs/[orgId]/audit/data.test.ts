import { beforeEach, describe, expect, it, vi } from "vitest";

const emailFindMany = vi.fn();
const webhookLimit = vi.fn();
const webhookOrderBy = vi.fn((..._a: unknown[]) => ({ limit: (...a: unknown[]) => webhookLimit(...a) }));

vi.mock("@playa-os/db", () => ({
  dbAdmin: {
    query: { emailLogs: { findMany: (...a: unknown[]) => emailFindMany(...a) } },
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({ orderBy: (...a: unknown[]) => webhookOrderBy(...a) })),
      })),
    })),
  },
  emailLogs: { sentAt: "emailLogs.sentAt", id: "emailLogs.id" },
  webhookLogs: { createdAt: "webhookLogs.createdAt", id: "webhookLogs.id" },
}));

// Tag the operators so ordering/keyset structure is assertable without the real ORM.
vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ and: a }),
  or: (...a: unknown[]) => ({ or: a }),
  desc: (c: unknown) => ({ desc: c }),
  eq: (c: unknown, v: unknown) => ({ eq: [c, v] }),
  lt: (c: unknown, v: unknown) => ({ lt: [c, v] }),
}));

import { getOrgAuditTimeline } from "./data";

const TARGET_ORG = "33333333-3333-4333-8333-333333333333";

function decode(raw: string) {
  return JSON.parse(Buffer.from(raw, "base64").toString("utf8"));
}

describe("getOrgAuditTimeline", () => {
  beforeEach(() => {
    emailFindMany.mockClear();
    webhookLimit.mockClear();
    webhookOrderBy.mockClear();
  });

  it("maps DB rows to AuditTimeline-shaped emailLogs + webhookLogs", async () => {
    emailFindMany.mockResolvedValue([
      {
        id: "e1",
        emailType: "member_approved",
        subject: "Welcome",
        sentAt: "2026-05-28T10:00:00.000Z",
        openedAt: "2026-05-28T10:05:00.000Z",
        clickedAt: null,
        profile: { name: "Ada" },
      },
    ]);
    webhookLimit.mockResolvedValue([
      {
        id: "w1",
        provider: "givebutter",
        eventType: "donation.created",
        processingStatus: "processed",
        errorMessage: null,
        createdAt: "2026-05-28T11:00:00.000Z",
      },
    ]);

    const result = await getOrgAuditTimeline(TARGET_ORG);

    expect(result.emailLogs).toEqual([
      {
        id: "e1",
        email_type: "member_approved",
        subject: "Welcome",
        sent_at: "2026-05-28T10:00:00.000Z",
        opened_at: "2026-05-28T10:05:00.000Z",
        clicked_at: null,
        user: { name: "Ada" },
      },
    ]);
    expect(result.webhookLogs).toEqual([
      {
        id: "w1",
        provider: "givebutter",
        event_type: "donation.created",
        processing_status: "processed",
        error_message: null,
        created_at: "2026-05-28T11:00:00.000Z",
      },
    ]);
  });

  it("returns empty arrays + null cursor when both sources are empty", async () => {
    emailFindMany.mockResolvedValue([]);
    webhookLimit.mockResolvedValue([]);
    const result = await getOrgAuditTimeline(TARGET_ORG);
    expect(result.emailLogs).toEqual([]);
    expect(result.webhookLogs).toEqual([]);
    expect(result.nextCursor).toBeNull();
  });

  it("orders both sources by (timestamp DESC, id DESC) for a deterministic keyset", async () => {
    emailFindMany.mockResolvedValue([]);
    webhookLimit.mockResolvedValue([]);
    await getOrgAuditTimeline(TARGET_ORG);

    const emailArgs = emailFindMany.mock.calls[0]?.[0] as { orderBy: unknown[] };
    expect(emailArgs.orderBy).toEqual([{ desc: "emailLogs.sentAt" }, { desc: "emailLogs.id" }]);

    expect(webhookOrderBy.mock.calls[0]).toEqual([{ desc: "webhookLogs.createdAt" }, { desc: "webhookLogs.id" }]);
  });

  it("returns a composite (timestamp, id) cursor per source when a page is full", async () => {
    // limit 2 → both sources fill the page, so both contribute a boundary.
    emailFindMany.mockResolvedValue([
      {
        id: "e1",
        emailType: "a",
        subject: "s",
        sentAt: "2026-05-28T10:00:00.000Z",
        openedAt: null,
        clickedAt: null,
        profile: null,
      },
      {
        id: "e2",
        emailType: "a",
        subject: "s",
        sentAt: "2026-05-28T09:00:00.000Z",
        openedAt: null,
        clickedAt: null,
        profile: null,
      },
    ]);
    webhookLimit.mockResolvedValue([
      {
        id: "w1",
        provider: "p",
        eventType: "x",
        processingStatus: null,
        errorMessage: null,
        createdAt: "2026-05-28T11:00:00.000Z",
      },
      {
        id: "w2",
        provider: "p",
        eventType: "x",
        processingStatus: null,
        errorMessage: null,
        createdAt: "2026-05-28T08:00:00.000Z",
      },
    ]);

    const result = await getOrgAuditTimeline(TARGET_ORG, { limit: 2 });

    expect(result.nextCursor).not.toBeNull();
    expect(decode(result.nextCursor as string)).toEqual({
      email: { ts: "2026-05-28T09:00:00.000Z", id: "e2" },
      webhook: { ts: "2026-05-28T08:00:00.000Z", id: "w2" },
    });
  });

  it("applies a composite keyset predicate (ts < c OR (ts = c AND id < id)) from a cursor", async () => {
    emailFindMany.mockResolvedValue([]);
    webhookLimit.mockResolvedValue([]);

    const cursor = Buffer.from(
      JSON.stringify({
        email: { ts: "2026-05-28T09:00:00.000Z", id: "e2" },
        webhook: { ts: "2026-05-28T08:00:00.000Z", id: "w2" },
      }),
      "utf8",
    ).toString("base64");

    await getOrgAuditTimeline(TARGET_ORG, { cursor });

    const emailWhere = (emailFindMany.mock.calls[0]?.[0] as { where: { and: unknown[] } })?.where.and;
    // The keyset OR clause is appended after the org-eq filter.
    expect(emailWhere).toContainEqual({
      or: [
        { lt: ["emailLogs.sentAt", "2026-05-28T09:00:00.000Z"] },
        { and: [{ eq: ["emailLogs.sentAt", "2026-05-28T09:00:00.000Z"] }, { lt: ["emailLogs.id", "e2"] }] },
      ],
    });
  });

  it("does not emit a cursor for a source that returned fewer than `limit` rows", async () => {
    // limit 5, only 1 row each → neither source has more, cursor is null.
    emailFindMany.mockResolvedValue([
      {
        id: "e1",
        emailType: "a",
        subject: "s",
        sentAt: "2026-05-28T10:00:00.000Z",
        openedAt: null,
        clickedAt: null,
        profile: null,
      },
    ]);
    webhookLimit.mockResolvedValue([
      {
        id: "w1",
        provider: "p",
        eventType: "x",
        processingStatus: null,
        errorMessage: null,
        createdAt: "2026-05-28T11:00:00.000Z",
      },
    ]);

    const result = await getOrgAuditTimeline(TARGET_ORG, { limit: 5 });
    expect(result.nextCursor).toBeNull();
  });

  it("clamps limit to >= 1 when given 0 or a negative value", async () => {
    emailFindMany.mockResolvedValue([]);
    webhookLimit.mockResolvedValue([]);

    await getOrgAuditTimeline(TARGET_ORG, { limit: 0 });
    expect((emailFindMany.mock.calls[0]?.[0] as { limit: number })?.limit).toBe(1);
    expect(webhookLimit.mock.calls[0]?.[0]).toBe(1);

    emailFindMany.mockClear();
    webhookLimit.mockClear();

    await getOrgAuditTimeline(TARGET_ORG, { limit: -10 });
    expect((emailFindMany.mock.calls[0]?.[0] as { limit: number })?.limit).toBe(1);
    expect(webhookLimit.mock.calls[0]?.[0]).toBe(1);
  });

  it("caps limit at the MAX_LIMIT (200)", async () => {
    emailFindMany.mockResolvedValue([]);
    webhookLimit.mockResolvedValue([]);

    await getOrgAuditTimeline(TARGET_ORG, { limit: 9999 });
    expect((emailFindMany.mock.calls[0]?.[0] as { limit: number })?.limit).toBe(200);
    expect(webhookLimit.mock.calls[0]?.[0]).toBe(200);
  });
});
