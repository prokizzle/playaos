import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockWhere, mockReturning, mockFindFirst, mockEnqueue, mockSigned } = vi.hoisted(() => ({
  mockWhere: vi.fn(),
  mockReturning: vi.fn(),
  mockFindFirst: vi.fn(),
  mockEnqueue: vi.fn(),
  mockSigned: vi.fn(),
}));

vi.mock("@playa-os/db/client", () => ({
  dbAdmin: {
    select: () => ({ from: () => ({ where: mockWhere }) }),
    insert: () => ({ values: () => ({ returning: mockReturning }) }),
    query: { memberPhotoExportJobs: { findFirst: mockFindFirst } },
  },
}));

vi.mock("@playa-os/db/schema", () => ({
  profiles: { id: "id", orgId: "orgId", role: "role", status: "status", name: "name", email: "email" },
  memberPhotoExportJobs: { id: "id", orgId: "orgId", storagePath: "storagePath", createdAt: "createdAt" },
}));

vi.mock("drizzle-orm", () => ({
  and: (...a: unknown[]) => ({ op: "and", a }),
  or: (...a: unknown[]) => ({ op: "or", a }),
  eq: (...a: unknown[]) => ({ op: "eq", a }),
  ilike: (...a: unknown[]) => ({ op: "ilike", a }),
  inArray: (...a: unknown[]) => ({ op: "inArray", a }),
  desc: (...a: unknown[]) => ({ op: "desc", a }),
}));

vi.mock("@playa-os/queue", () => ({ enqueue: mockEnqueue }));
vi.mock("@playa-os/portal-infra/storage/client", () => ({ getSignedDownloadUrl: mockSigned }));

import { createMemberPhotoExportJob, getMemberPhotoExportDownloadUrl } from "./photo-export";

const ORG_ID = "22222222-2222-4222-8222-222222222222";
const JOB_ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("createMemberPhotoExportJob", () => {
  it("resolves the filter, writes the job, and enqueues the build", async () => {
    mockWhere.mockResolvedValue([{ id: "p1" }, { id: "p2" }]);
    mockReturning.mockResolvedValue([{ id: JOB_ID, fileName: "member-photos-2026-09-30.zip" }]);
    mockEnqueue.mockResolvedValue({ msgId: 1 });

    const job = await createMemberPhotoExportJob({
      orgId: ORG_ID,
      profileId: "profile-1",
      filters: { role: "member", status: "active" },
    });

    expect(job).toMatchObject({ id: JOB_ID, totalMembers: 2, status: "queued" });
    expect(mockEnqueue).toHaveBeenCalledWith("photo_export", {
      type: "photo_export",
      jobId: JOB_ID,
      orgId: ORG_ID,
      retryCount: 0,
    });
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
