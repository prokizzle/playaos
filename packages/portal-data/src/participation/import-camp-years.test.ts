import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@playa-os/db/client", () => ({ dbAdmin: {} }));

const { patchOf } = await import("./import-camp-years");
const { ANNUAL_CAMP_DETAILS_FIELDS, ANNUAL_PARTICIPATION_FIELDS, toSnakeCase } = await import("./field-map");

describe("patchOf", () => {
  it("carries every field-map column, null included, under its annual field name", () => {
    const fields = [...ANNUAL_PARTICIPATION_FIELDS, ...ANNUAL_CAMP_DETAILS_FIELDS];
    const values = Object.fromEntries(fields.map((field, i) => [toSnakeCase(field), i === 0 ? null : `v-${field}`]));
    const patch = patchOf({ ...values, id: "row", user_id: "p", year: 2024, org_id: "o" });
    expect(Object.keys(patch).sort()).toEqual([...fields].sort());
    expect(patch).toMatchObject({ [fields[0] as string]: null, [fields[1] as string]: `v-${fields[1]}` });
  });

  it("leaves out a column the row does not carry, so the writer keeps its value", () => {
    expect(patchOf({ arrival_date: "2024-08-25" })).toEqual({ arrivalDate: "2024-08-25" });
  });
});
