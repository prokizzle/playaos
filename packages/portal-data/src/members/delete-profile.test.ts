import { applications, profiles, shiftSignups } from "@playa-os/db/schema";
import { beforeEach, expect, it, vi } from "vitest";

const m = vi.hoisted(() => ({ order: [] as unknown[], lock: vi.fn() }));
vi.mock("./profile-delete-lock", () => ({ lockProfilesForDelete: m.lock }));

import { deleteOrgProfile } from "./delete-profile";

const tx = { delete: (table: unknown) => ({ where: async () => m.order.push(table) }) };
const db = { transaction: (run: (t: typeof tx) => unknown) => run(tx) } as unknown as Parameters<
  typeof deleteOrgProfile
>[0];

beforeEach(() => {
  m.order = [];
  m.lock.mockReset().mockImplementation(async () => {
    m.order.push("lock");
    return new Set();
  });
});

it("locks the profile and its referees, then deletes applications, signups and the profile", async () => {
  await deleteOrgProfile(db, "org-1", "profile-1");

  expect(m.lock).toHaveBeenCalledWith(tx, "org-1", ["profile-1"]);
  expect(m.order).toEqual(["lock", applications, shiftSignups, profiles]);
});

it("deletes nothing when the lock reports a conflict", async () => {
  m.lock.mockRejectedValueOnce(new Error("conflict"));
  await expect(deleteOrgProfile(db, "org-1", "profile-1")).rejects.toThrow("conflict");
  expect(m.order).toEqual([]);
});
