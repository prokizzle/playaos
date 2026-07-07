import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMock = vi.hoisted(() => {
  // Rows returned by the `dbAdmin.select(...).from(...).where(...).orderBy(...)` chain.
  const rows: { value: unknown[] } = { value: [] };
  return {
    select: vi.fn(() => ({ from: () => ({ where: () => ({ orderBy: () => Promise.resolve(rows.value) }) }) })),
    __rows: rows,
  };
});
const resolveCampKeyMock = vi.hoisted(() => vi.fn());

vi.mock("@playa-os/db/client", () => ({ dbAdmin: dbMock }));
vi.mock("@playa-os/db/schema", () => ({ commitments: {} }));
vi.mock("@playa-os/portal-infra/embed/camp-key", () => ({
  resolveCampKey: (...args: unknown[]) => resolveCampKeyMock(...args),
}));

import { embedCommitments } from "../commitments";

function req(headers?: Record<string, string>) {
  return embedCommitments.request("/", headers ? { headers } : undefined);
}

beforeEach(() => {
  vi.clearAllMocks();
  dbMock.__rows.value = [];
});

describe("GET /api/embed/v1/commitments", () => {
  it("returns 400 when the X-Camp-Key header is missing", async () => {
    const res = await req();
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe("missing_camp_key");
  });

  it("returns 401 for an invalid camp key", async () => {
    resolveCampKeyMock.mockResolvedValue(null);
    const res = await req({ "x-camp-key": "pk_live_bad" });
    expect(res.status).toBe(401);
    expect((await res.json()).code).toBe("invalid_camp_key");
  });

  it("returns active commitment definitions for the calendar year", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    dbMock.__rows.value = [
      {
        id: "c1",
        name: "shifts",
        displayName: "Shifts",
        description: "How many",
        dataType: "integer",
        minValue: 1,
        maxValue: 5,
      },
      {
        id: "c2",
        name: "early",
        displayName: "Early arrival",
        description: null,
        dataType: "boolean",
        minValue: null,
        maxValue: null,
      },
    ];

    const res = await req({ "x-camp-key": "pk_live_ok" });
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.commitments).toHaveLength(2);
    expect(body.commitments[0]).toMatchObject({ id: "c1", dataType: "integer", minValue: 1, maxValue: 5 });
    expect(body.commitments[1]).toMatchObject({ id: "c2", dataType: "boolean" });
    expect(res.headers.get("Cache-Control")).toContain("max-age=60");
  });

  it("returns an empty array when the org has no active commitments", async () => {
    resolveCampKeyMock.mockResolvedValue("org-1");
    dbMock.__rows.value = [];

    const res = await req({ "x-camp-key": "pk_live_ok" });
    expect(res.status).toBe(200);
    expect(dbMock.select).toHaveBeenCalled();
    expect((await res.json()).commitments).toEqual([]);
  });
});
