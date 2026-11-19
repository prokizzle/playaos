import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockWhere, mockReturning, mockFindFirst, mockEventFindFirst, mockEnqueue, mockSigned } = vi.hoisted(() => ({
  mockWhere: vi.fn(),
  mockEventFindFirst: vi.fn(),
  mockReturning: vi.fn(),
  mockFindFirst: vi.fn(),
  mockEnqueue: vi.fn(),
  mockSigned: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: mockWhere }) }),
    insert: () => ({ values: () => ({ returning: mockReturning }) }),
    query: { memberPhotoExportJobs: { findFirst: mockFindFirst }, events: { findFirst: mockEventFindFirst } },
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  eventParticipations: {
    orgId: "partOrg",
    eventId: "partEvent",
    profileId: "partProfile",
    attendanceResponse: "attendance",
  },
  events: { id: "eventId", orgId: "eventOrg" },
  profiles: {
    isTestAccount: "isTest",
    firstName: "firstName",
    lastName: "lastName",
    id: "id",
    orgId: "orgId",
    role: "role",
    status: "status",
    name: "name",
    email: "email",
  },
  memberPhotoExportJobs: {
    requestedByProfileId: "requestedBy",
    id: "id",
    orgId: "orgId",
    storagePath: "storagePath",
    createdAt: "createdAt",
  },
}));

vi.mock("drizzle-orm", () => ({
  sql: (...a: unknown[]) => ({ op: "sql", a }),
  and: (...a: unknown[]) => ({ op: "and", a }),
  or: (...a: unknown[]) => ({ op: "or", a }),
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  ilike: (...a: unknown[]) => ({ op: "ilike", a }),
  inArray: (...a: unknown[]) => ({ op: "inArray", a }),
  desc: (...a: unknown[]) => ({ op: "desc", a }),
}));

vi.mock("@playa-os/db/queries", () => ({
  memberNameSearch: (...a: unknown[]) => ({ op: "memberNameSearch", a }),
  escapeLikePattern: (value: string) => value.replace(/[\\%_]/g, "\\$&"),
}));
vi.mock("@playa-os/queue", () => ({ enqueue: mockEnqueue }));
vi.mock("@playa-os/portal-infra/storage/client", () => ({ getSignedDownloadUrl: mockSigned }));

import { NotFoundError } from "@playa-os/portal-infra/errors";

import { createMemberPhotoExportJob, getMemberPhotoExportDownloadUrl, getMemberPhotoExportJob } from "./photo-export";

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID = "11111111-1111-4111-8111-111111111111";
const EVENT_ID = "33333333-3333-4333-8333-333333333333";

beforeEach(() => {
  vi.clearAllMocks();
  mockEventFindFirst.mockResolvedValue({ id: EVENT_ID });
});

describe("createMemberPhotoExportJob", () => {
  it("resolves the filter, writes the job, and enqueues the build", async () => {
    mockWhere.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    mockReturning.mockResolvedValue([{ id: JOB_ID, fileName: "member-photos-2026-09-30.zip" }]);
    mockEnqueue.mockResolvedValue({ msgId: 1 });

    const job = await createMemberPhotoExportJob({
      orgId: ORG_ID,
      profileId: "profile-1",
      filters: { role: "member", status: "active", eventId: EVENT_ID },
    });

    expect(job).toMatchObject({ id: JOB_ID, totalMembers: 2, status: "queued" });
    expect(mockEnqueue).toHaveBeenCalledWith("photo_export", {
      type: "photo_export",
      jobId: JOB_ID,
      orgId: ORG_ID,
      eventId: EVENT_ID,
      retryCount: 0,
    });
  });

  it("rejects an event outside the camp before resolving members or writing a job", async () => {
    mockEventFindFirst.mockResolvedValue(undefined);

    await expect(
      createMemberPhotoExportJob({ orgId: ORG_ID, profileId: "admin", filters: { eventId: EVENT_ID } }),
    ).rejects.toBeInstanceOf(NotFoundError);
    expect(JSON.stringify(mockEventFindFirst.mock.calls[0][0])).toContain(ORG_ID);
    expect(mockWhere).not.toHaveBeenCalled();
    expect(mockReturning).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
});

describe("getMemberPhotoExportDownloadUrl", () => {
  it("returns a signed URL for a completed export", async () => {
    mockFindFirst.mockResolvedValue({ status: "completed", storagePath: `${ORG_ID}/${JOB_ID}.zip` });
    mockSigned.mockResolvedValue("https://signed.example/zip");

    await expect(getMemberPhotoExportDownloadUrl(ORG_ID, JOB_ID)).resolves.toBe("https://signed.example/zip");
    expect(mockSigned).toHaveBeenCalledWith("photo-exports", `${ORG_ID}/${JOB_ID}.zip`, 3600);
  });

  it("returns null while the export is not ready", async () => {
    mockFindFirst.mockResolvedValue({ status: "processing", storagePath: null });
    await expect(getMemberPhotoExportDownloadUrl(ORG_ID, JOB_ID)).resolves.toBeNull();
    expect(mockSigned).not.toHaveBeenCalled();
  });

  it("returns null when the job does not exist", async () => {
    mockFindFirst.mockResolvedValue(undefined);
    await expect(getMemberPhotoExportDownloadUrl(ORG_ID, JOB_ID)).resolves.toBeNull();
  });
});

it("excludes test accounts and resolves attendance against the selected event", async () => {
  mockWhere.mockResolvedValue([]);
  mockReturning.mockResolvedValue([{ id: JOB_ID, fileName: "x.zip" }]);
  await createMemberPhotoExportJob({
    orgId: ORG_ID,
    profileId: "admin",
    filters: { attending: "true", eventId: EVENT_ID, search: "a%b" },
  });
  const filter = JSON.stringify(mockWhere.mock.calls[0][0]);
  expect(filter).toContain('"isTest",false');
  expect(filter).toContain(EVENT_ID);
  expect(filter).toContain("partOrg");
  expect(filter).toContain("partEvent");
  expect(filter).toContain("partProfile");
  expect(filter).not.toContain("year");
  expect(filter).toContain("a\\\\%b");
  // ADR-130: names use the shared predicate; only email stays a literal ILIKE.
  expect(filter).toContain('{"op":"memberNameSearch","a":["name","a%b"]}');
  expect(filter).toContain('{"op":"memberNameSearch","a":["firstName","a%b"]}');
  expect(filter).toContain('{"op":"memberNameSearch","a":["lastName","a%b"]}');
  // Declined and cancelled participations count as no participation.
  expect(filter).toContain("legacy_unknown");
  expect(filter).not.toContain("declined");
});
it.each([
  ["omitted", undefined],
  ["all", "all"],
] as const)("scopes the export to the event's participants when attending is %s", async (_label, attending) => {
  mockWhere.mockResolvedValue([]);
  mockReturning.mockResolvedValue([{ id: JOB_ID, fileName: "x.zip" }]);
  await createMemberPhotoExportJob({
    orgId: ORG_ID,
    profileId: "admin",
    filters: { eventId: EVENT_ID, ...(attending ? { attending } : {}) },
  });
  const filter = JSON.stringify(mockWhere.mock.calls[0][0]);
  expect(filter).toContain(EVENT_ID);
  expect(filter).toContain("partEvent");
  expect(filter).toContain("partProfile");
  expect(filter).not.toContain("'attending'");
  expect(filter).toContain("waitlisted");
  expect(filter).not.toContain("cancelled");
});
it("scopes export lookup to requesting admin as well as camp", async () => {
  await getMemberPhotoExportJob(ORG_ID, JOB_ID, "admin-owner");
  const filter = JSON.stringify(mockFindFirst.mock.calls[0][0]);
  expect(filter).toContain(ORG_ID);
  expect(filter).toContain('"requestedBy","admin-owner"');
});
