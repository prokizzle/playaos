import { describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/portal-infra/errors/logger", () => ({ logError: vi.fn() }));

import { addNote, getAnnotations, setScore, setTags } from "./annotations";

const base = { orgId: "org-1", applicationId: "app-1" } as const;

describe("getAnnotations", () => {
  it("assembles tags + notes + scores with Promise.all", async () => {
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([{ tags: ["x"] }]) }) })
        .mockReturnValueOnce({
          from: () => ({
            where: () => ({
              orderBy: () =>
                Promise.resolve([{ id: "n1", authorId: "a1", authorName: "A", body: "b", createdAt: "t" }]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: () => ({
            where: () => Promise.resolve([{ adminId: "a1", adminName: "A", value: 4, updatedAt: "t" }]),
          }),
        }),
    } as never;

    const res = await getAnnotations({ db, ...base });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.tags).toEqual(["x"]);
      expect(res.value.notes).toHaveLength(1);
      expect(res.value.scores[0].value).toBe(4);
    }
  });

  it("returns not_found when the application is missing in the org", async () => {
    const db = {
      select: vi
        .fn()
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([]) }) })
        .mockReturnValueOnce({
          from: () => ({ where: () => ({ orderBy: () => Promise.resolve([]) }) }),
        })
        .mockReturnValueOnce({ from: () => ({ where: () => Promise.resolve([]) }) }),
    } as never;
    const res = await getAnnotations({ db, ...base });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

describe("addNote", () => {
  function insertDb(returns: unknown[]) {
    return {
      execute: vi.fn().mockResolvedValue(returns),
      insert: vi.fn().mockReturnValue({ values: () => Promise.resolve(undefined) }), // audit log
    } as never;
  }
  it("inserts a note (and writes the audit log) when the app exists", async () => {
    const db = insertDb([{ id: "n1", authorId: "a1", authorName: "A", body: "hi", createdAt: "t" }]);
    const res = await addNote({ db, ...base, authorId: "a1", authorName: "A", body: "hi" });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.id).toBe("n1");
  });
  it("returns not_found when the app does not exist (zero rows)", async () => {
    const db = insertDb([]);
    const res = await addNote({ db, ...base, authorId: "a1", authorName: "A", body: "hi" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
  it("rejects an empty body", async () => {
    const res = await addNote({ db: {} as never, ...base, authorId: "a1", authorName: "A", body: "   " });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
});

describe("setTags", () => {
  function updateDb(returns: unknown[]) {
    return {
      update: () => ({ set: () => ({ where: () => ({ returning: () => Promise.resolve(returns) }) }) }),
    } as never;
  }
  it("replaces tags and returns them", async () => {
    const res = await setTags({ db: updateDb([{ tags: ["a", "b"] }]), ...base, tags: ["a", "b"] });
    expect(res).toEqual({ ok: true, value: ["a", "b"] });
  });
  it("returns not_found when no row updated", async () => {
    const res = await setTags({ db: updateDb([]), ...base, tags: ["a"] });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});

describe("setScore", () => {
  function upsertDb(returns: unknown[]) {
    return { execute: vi.fn().mockResolvedValue(returns) } as never;
  }
  it("rejects an out-of-range value", async () => {
    const res = await setScore({ db: {} as never, ...base, adminId: "a1", adminName: "A", value: 9 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("validation");
  });
  it("upserts and returns the score", async () => {
    const res = await setScore({
      db: upsertDb([{ adminId: "a1", adminName: "A", value: 4, updatedAt: "t" }]),
      ...base,
      adminId: "a1",
      adminName: "A",
      value: 4,
    });
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.value.value).toBe(4);
  });
  it("returns not_found when the app gate yields zero rows", async () => {
    const res = await setScore({ db: upsertDb([]), ...base, adminId: "a1", adminName: "A", value: 4 });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.code).toBe("not_found");
  });
});
