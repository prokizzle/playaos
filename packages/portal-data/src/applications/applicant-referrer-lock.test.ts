import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playa-os/db/schema", () => ({ profiles: { id: "id", orgId: "org_id", role: "role", status: "status" } }));
vi.mock("drizzle-orm", () => ({
  and: (...parts: unknown[]) => parts,
  eq: (column: unknown, value: unknown) => ({ column, value }),
}));

import { lockApplicantAndReferrer } from "./applicant-referrer-lock";

const m = vi.hoisted(() => ({
  existing: new Map<string, { role: string; status: string }>(),
  calls: [] as { id: string; mode: string }[],
}));

type Part = { column: unknown; value: string };
const tx = {
  select: () => ({
    from: () => ({
      where: (parts: Part[]) => ({
        for: async (mode: string) => {
          const id = parts.find((part) => part.column === "id")?.value ?? "";
          m.calls.push({ id, mode });
          const row = m.existing.get(id);
          return row ? [row] : [];
        },
      }),
    }),
  }),
} as unknown as Parameters<typeof lockApplicantAndReferrer>[0];

const A = "aaaaaaaa-0000-4000-8000-000000000000";
const B = "bbbbbbbb-0000-4000-8000-000000000000";

beforeEach(() => {
  m.calls = [];
  m.existing = new Map([
    [A, { role: "applicant", status: "pending" }],
    [B, { role: "member", status: "active" }],
  ]);
});

describe("lockApplicantAndReferrer (playa-0i3qp.11.2.39 PR3b-B review)", () => {
  it("locks a lower-id referrer before the applicant, NO KEY UPDATE then FOR UPDATE", async () => {
    const result = await lockApplicantAndReferrer(tx, "org", B, A);
    expect(m.calls).toEqual([
      { id: A, mode: "no key update" },
      { id: B, mode: "update" },
    ]);
    expect(result).toEqual({ applicant: { role: "member", status: "active" }, referrerLocked: true });
  });

  it("locks a lower-id applicant before the referrer", async () => {
    await lockApplicantAndReferrer(tx, "org", A, B);
    expect(m.calls).toEqual([
      { id: A, mode: "update" },
      { id: B, mode: "no key update" },
    ]);
  });

  it("locks the referrer of a new applicant, who has no row yet", async () => {
    const result = await lockApplicantAndReferrer(tx, "org", null, B);
    expect(m.calls).toEqual([{ id: B, mode: "no key update" }]);
    expect(result).toEqual({ applicant: null, referrerLocked: true });
  });

  it("sorts uppercase ids as Postgres orders uuids", async () => {
    await lockApplicantAndReferrer(tx, "org", B.toUpperCase(), A.toUpperCase());
    expect(m.calls.map((call) => call.id)).toEqual([A, B]);
  });

  it("locks a self-referral once, FOR UPDATE", async () => {
    await lockApplicantAndReferrer(tx, "org", A, A);
    expect(m.calls).toEqual([{ id: A, mode: "update" }]);
  });

  it("reports a referrer that is not in the org", async () => {
    m.existing.delete(B);
    expect(await lockApplicantAndReferrer(tx, "org", A, B)).toMatchObject({ referrerLocked: false });
  });

  it("does nothing without ids", async () => {
    expect(await lockApplicantAndReferrer(tx, "org", undefined, null)).toEqual({
      applicant: null,
      referrerLocked: false,
    });
    expect(m.calls).toEqual([]);
  });
});
