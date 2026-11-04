// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

import {
  buildMemberCsv,
  csvEscape,
  extensionFor,
  type PhotoExportDeps,
  type PhotoExportJobPatch,
  type PhotoExportProfile,
  photoFileName,
  processPhotoExportMessage,
} from "./photo-export";

const JOB_ID = "11111111-1111-4111-8111-111111111111";
const ORG_ID = "22222222-2222-4222-8222-222222222222";
const EVENT_ID = "33333333-3333-4333-8333-333333333333";

interface Recorder {
  updates: Array<{ id: string; orgId: string; patch: PhotoExportJobPatch }>;
  uploads: Array<{ path: string; bytes: Uint8Array }>;
}

function fakeDeps(
  profiles: PhotoExportProfile[],
  overrides: Partial<PhotoExportDeps> = {},
): { deps: PhotoExportDeps; rec: Recorder } {
  const rec: Recorder = { updates: [], uploads: [] };
  const deps: PhotoExportDeps = {
    getJob: async () => ({
      id: JOB_ID,
      org_id: ORG_ID,
      status: "queued",
      profile_ids: profiles.map((p) => p.id),
      file_name: "wafflecamp-photos.zip",
      filters: { eventId: EVENT_ID },
    }),
    updateJob: async (id, orgId, patch) => {
      rec.updates.push({ id, orgId, patch });
    },
    listProfiles: async () => profiles,
    uploadArchive: async (path, bytes) => {
      rec.uploads.push({ path, bytes });
    },
    fetchPhoto: async () => ({
      bytes: new Uint8Array([1, 2, 3, 4]),
      contentType: "image/jpeg",
    }),
    // Zip bytes are opaque here; encode the entry names so the test can assert assembly.
    buildZip: (files) =>
      new TextEncoder().encode(
        `PK\u0003\u0004${Object.keys(files).join("\n")}`,
      ),
    maxArchiveBytes: 200 * 1024 * 1024,
    ...overrides,
  };
  return { deps, rec };
}

const withPhoto: PhotoExportProfile = {
  id: "p1",
  first_name: "Ada",
  last_name: "Lovelace",
  email: "ada@example.com",
  profile_photo_path: "https://cdn.example.com/a.jpg",
};
const noPhoto: PhotoExportProfile = {
  id: "p2",
  first_name: "Grace",
  last_name: "Hopper",
  email: "grace@example.com",
  profile_photo_path: null,
};

describe("processPhotoExportMessage", () => {
  it("marks the job processing, uploads a ZIP, and records counts", async () => {
    const { deps, rec } = fakeDeps([withPhoto, noPhoto]);

    await processPhotoExportMessage({
      type: "photo_export",
      jobId: JOB_ID,
      orgId: ORG_ID,
      retryCount: 0,
    }, deps);

    expect(rec.updates[0].patch.status).toBe("processing");
    const completed = rec.updates.at(-1)?.patch;
    expect(completed).toMatchObject({
      status: "completed",
      photos_included: 1,
      photos_missing: 1,
      photos_failed: 0,
    });
    expect(completed?.storage_path).toBe(`${ORG_ID}/${JOB_ID}.zip`);
    expect(rec.uploads).toHaveLength(1);
    expect(rec.uploads[0].path).toBe(`${ORG_ID}/${JOB_ID}.zip`);
    // ZIP local-file header, and the stored (uncompressed) CSV name is in the bytes.
    const bytes = rec.uploads[0].bytes;
    expect(bytes[0]).toBe(0x50);
    expect(bytes[1]).toBe(0x4b);
    expect(new TextDecoder().decode(bytes)).toContain("members.csv");
  });

  it("is idempotent for an already-completed job", async () => {
    const { deps, rec } = fakeDeps([withPhoto], {
      getJob: async () => ({
        id: JOB_ID,
        org_id: ORG_ID,
        status: "completed",
        profile_ids: [withPhoto.id],
        file_name: "x.zip",
      }),
    });

    await processPhotoExportMessage({
      type: "photo_export",
      jobId: JOB_ID,
      orgId: ORG_ID,
      retryCount: 0,
    }, deps);

    expect(rec.updates).toHaveLength(0);
    expect(rec.uploads).toHaveLength(0);
  });

  it("rejects a malformed eventId before touching the job", async () => {
    const getJob = vi.fn(async () => null);
    const { deps } = fakeDeps([], { getJob });

    await expect(
      processPhotoExportMessage({ type: "photo_export", jobId: JOB_ID, orgId: ORG_ID, eventId: "2026", retryCount: 0 }, deps),
    ).rejects.toThrow(/Invalid eventId/);
    expect(getJob).not.toHaveBeenCalled();
  });

  it("drops (does not throw) when the job is gone", async () => {
    const { deps, rec } = fakeDeps([], { getJob: async () => null });

    await processPhotoExportMessage({
      type: "photo_export",
      jobId: JOB_ID,
      orgId: ORG_ID,
      retryCount: 0,
    }, deps);

    expect(rec.updates).toHaveLength(0);
  });

  it("counts a failed photo fetch and still completes", async () => {
    const { deps, rec } = fakeDeps([withPhoto], {
      fetchPhoto: async () => {
        throw new Error("HTTP 404");
      },
    });

    await processPhotoExportMessage({
      type: "photo_export",
      jobId: JOB_ID,
      orgId: ORG_ID,
      retryCount: 0,
    }, deps);

    expect(rec.updates.at(-1)?.patch).toMatchObject({
      status: "completed",
      photos_included: 0,
      photos_failed: 1,
    });
  });

  it("fails the job when the archive would exceed the cap, without counting it as a photo error", async () => {
    // fetchPhoto yields 4 bytes; a 4-byte cap lets one through and trips on the second.
    const { deps, rec } = fakeDeps([withPhoto, {
      ...noPhoto,
      id: "p3",
      profile_photo_path: "https://cdn.example.com/c.jpg",
    }], {
      maxArchiveBytes: 4,
    });

    await expect(
      processPhotoExportMessage({
        type: "photo_export",
        jobId: JOB_ID,
        orgId: ORG_ID,
        retryCount: 0,
      }, deps),
    ).rejects.toThrow(/exceeds 4 bytes/);
    expect(rec.uploads).toHaveLength(0);
    expect(rec.updates.at(-1)?.patch).toMatchObject({ status: "failed" });
  });

  it("marks the job failed and rethrows when the upload fails", async () => {
    const { deps, rec } = fakeDeps([withPhoto], {
      uploadArchive: async () => {
        throw new Error("bucket down");
      },
    });

    await expect(
      processPhotoExportMessage({
        type: "photo_export",
        jobId: JOB_ID,
        orgId: ORG_ID,
        retryCount: 0,
      }, deps),
    ).rejects.toThrow("bucket down");
    expect(rec.updates.at(-1)?.patch).toMatchObject({
      status: "failed",
      error_message: "bucket down",
    });
  });
});

describe("event scoping (playa-0i3qp.11.4.5)", () => {
  const message = { type: "photo_export", jobId: JOB_ID, orgId: ORG_ID, retryCount: 0 };

  it("reads attendance from the job's event", async () => {
    const listProfiles = vi.fn(async () => [withPhoto]);
    const { deps } = fakeDeps([withPhoto], { listProfiles });

    await processPhotoExportMessage({ ...message, eventId: EVENT_ID }, deps);

    expect(listProfiles).toHaveBeenCalledWith(ORG_ID, ["p1"], EVENT_ID);
  });

  it.each([
    ["a year only", { year: 2026 }],
    ["no event at all", {}],
  ])("rejects a job created before event scoping (%s) with a clear error, without retrying", async (_label, filters) => {
    const listProfiles = vi.fn(async () => [withPhoto]);
    const { deps, rec } = fakeDeps([withPhoto], {
      listProfiles,
      getJob: async () => ({
        id: JOB_ID,
        org_id: ORG_ID,
        status: "queued",
        profile_ids: ["p1"],
        file_name: "x.zip",
        filters,
      }),
    });

    await expect(processPhotoExportMessage(message, deps)).resolves.toBeUndefined();

    expect(rec.updates).toEqual([
      {
        id: JOB_ID,
        orgId: ORG_ID,
        patch: {
          status: "failed",
          error_message: "This export was requested before exports were scoped to an event. Request it again for an event.",
        },
      },
    ]);
    expect(listProfiles).not.toHaveBeenCalled();
    expect(rec.uploads).toHaveLength(0);
  });

  it("fails a message whose event disagrees with its job, before touching the job", async () => {
    const { deps, rec } = fakeDeps([withPhoto]);

    await expect(
      processPhotoExportMessage({ ...message, eventId: "44444444-4444-4444-8444-444444444444" }, deps),
    ).rejects.toThrow("photo-export: message event does not match job");
    expect(rec.updates).toHaveLength(0);
  });
});

describe("export helpers", () => {
  it("neutralises CSV formula lead-ins and escapes quotes", () => {
    expect(csvEscape("=SUM(A1)")).toBe('"\'=SUM(A1)"');
    expect(csvEscape('say "hi"')).toBe('"say ""hi"""');
    expect(csvEscape("plain")).toBe('"plain"');
  });

  it("derives extensions from content type then URL", () => {
    expect(extensionFor("image/png", "x")).toBe("png");
    expect(extensionFor("image/webp", "x")).toBe("webp");
    expect(extensionFor(null, "https://x/y.JPG?v=2")).toBe("jpg");
    expect(extensionFor(null, "https://x/noext")).toBe("jpg");
  });

  it("indexes photo file names so duplicates stay unique", () => {
    expect(photoFileName(withPhoto, 0, "jpg")).toBe(
      "photos/001-lovelace-ada.jpg",
    );
    expect(photoFileName({ ...withPhoto, last_name: null }, 12, "png")).toBe(
      "photos/013-member-ada.png",
    );
  });

  it("writes a header and one row per member", () => {
    const csv = buildMemberCsv([withPhoto, noPhoto]);
    expect(csv.startsWith("first_name,last_name,email,has_photo,member_id"))
      .toBe(true);
    expect(csv).toContain('"Ada","Lovelace","ada@example.com","yes"');
    expect(csv).toContain('"Grace","Hopper","grace@example.com","no"');
  });
});

it("exports originals and a manifest connecting filename, attendance and failure reason", async () => {
  const paths: string[] = [];
  let manifest = "";
  const { deps } = fakeDeps([{
    ...withPhoto,
    profile_photo_original_path: "original.png",
    attendance_response: "attending",
    role: "member",
    status: "active",
  }, { ...noPhoto }], {
    fetchPhoto: async (path) => {
      paths.push(path);
      return { bytes: new Uint8Array([1]), contentType: "image/png" };
    },
    buildZip: (files) => {
      manifest = new TextDecoder().decode(files["members.csv"]);
      return new Uint8Array([1]);
    },
  });
  await processPhotoExportMessage({
    type: "photo_export",
    jobId: JOB_ID,
    orgId: ORG_ID,
    retryCount: 0,
  }, deps);
  expect(paths).toEqual(["original.png"]);
  expect(manifest).toContain("photos/001-lovelace-ada.png");
  expect(manifest).toContain("attending");
  expect(manifest).toContain("No profile photo uploaded");
});
