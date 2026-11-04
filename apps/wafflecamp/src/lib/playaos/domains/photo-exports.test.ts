import type { PlayaOSClient } from "@playaos/api-client";
import { describe, expect, it, vi } from "vitest";

import { buildPhotoExportOperations } from "./photo-exports";

describe("photo export facade", () => {
  const EVENT_ID = "33333333-3333-4333-8333-333333333333";
  const event = (id: string) => ({ id, name: "Burning Man", status: "published" });

  it("exports for the camp's single published event, keeping the attending filter and search", async () => {
    const create = vi.fn().mockResolvedValue({ id: "job", status: "pending", createdAt: "now" });
    const list = vi.fn().mockResolvedValue([event(EVENT_ID)]);
    const domain = buildPhotoExportOperations(
      () => ({ photoExports: { create }, events: { list } }) as unknown as PlayaOSClient,
      "playaos",
    );
    expect(
      await domain.createExport({ role: "all", status: "active", attending: "true", q: "Ada" }, "legacy-id"),
    ).toEqual({ jobId: "job", status: "pending", createdAt: "now" });
    expect(list).toHaveBeenCalledWith({ status: "published" });
    expect(create).toHaveBeenCalledWith({
      eventId: EVENT_ID,
      role: "all",
      status: "active",
      attending: "true",
      search: "Ada",
    });
  });

  it.each([
    ["no published event", []],
    ["several published events", [event(EVENT_ID), event("44444444-4444-4444-8444-444444444444")]],
  ])("refuses to guess an event when the camp has %s", async (_label, events) => {
    const create = vi.fn();
    const list = vi.fn().mockResolvedValue(events);
    const domain = buildPhotoExportOperations(
      () => ({ photoExports: { create }, events: { list } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await expect(
      domain.createExport({ role: "all", status: "all", attending: "all", q: "" }, "actor"),
    ).rejects.toMatchObject({ code: "VALIDATION", message: expect.stringMatching(/select an event/i) });
    expect(create).not.toHaveBeenCalled();
  });
  it("maps progress fields without inventing processing timestamps", async () => {
    const get = vi.fn().mockResolvedValue({
      id: "job",
      status: "processing",
      totalMembers: 10,
      photosIncluded: 4,
      photosMissing: 2,
      photosFailed: 1,
      fileName: null,
      errorMessage: null,
      createdAt: "created",
      startedAt: "started",
      completedAt: null,
    });
    const domain = buildPhotoExportOperations(() => ({ photoExports: { get } }) as unknown as PlayaOSClient, "playaos");
    expect(await domain.getExport("job", "actor")).toEqual({
      id: "job",
      status: "processing",
      totalMembers: 10,
      photosExported: 4,
      missingPhotos: 2,
      failedPhotos: 1,
      fileName: null,
      errorMessage: null,
      createdAt: "created",
      startedAt: "started",
      completedAt: null,
    });
  });
});

it("loads the gallery with all pages and the acting admin's export history", async () => {
  const member = {
    id: "m",
    name: "Ada",
    email: "ada@example.com",
    role: "member",
    status: "active",
    attendanceResponse: "attending",
    profilePhotoPath: "https://cdn.example/photo.jpg",
  };
  const list = vi
    .fn()
    .mockResolvedValueOnce({ data: Array.from({ length: 100 }, () => member), total: 101 })
    .mockResolvedValueOnce({ data: [{ ...member, id: "last" }], total: 101 });
  const jobs = vi.fn().mockResolvedValue([
    {
      id: "job",
      status: "processing",
      totalMembers: 101,
      photosIncluded: 10,
      photosMissing: 1,
      photosFailed: 0,
      fileName: null,
      errorMessage: null,
      createdAt: "now",
      startedAt: "now",
      completedAt: null,
    },
  ]);
  const EVENT_ID = "33333333-3333-4333-8333-333333333333";
  const eventsList = vi.fn().mockResolvedValue([{ id: EVENT_ID, name: "Burning Man", status: "published" }]);
  const domain = buildPhotoExportOperations(
    () =>
      ({ members: { list }, photoExports: { list: jobs }, events: { list: eventsList } }) as unknown as PlayaOSClient,
    "playaos",
  );
  const result = await domain.getGallery({ role: "all", status: "active", attending: "true", q: "Ada" }, "actor");
  expect(result.members).toHaveLength(101);
  expect(result.members[100]).toMatchObject({ id: "last", displayPhotoUrl: member.profilePhotoPath });
  expect(result.jobs[0]).toMatchObject({ photosExported: 10, missingPhotos: 1 });
  expect(eventsList).toHaveBeenCalledWith({ status: "published" });
  expect(list).toHaveBeenLastCalledWith(
    expect.objectContaining({
      roles: "member,admin,super_admin",
      statuses: "active",
      eventId: EVENT_ID,
      attending: "true",
      offset: 100,
    }),
  );
});
