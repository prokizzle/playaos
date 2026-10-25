import { afterEach, expect, it, vi } from "vitest";
import { parseSheetdbRows, sheetdbRowsByEmail } from "./read";
const row = {
  submitted_at: "2020",
  name: "Name",
  playa_name: "",
  email: " A@test.com ",
  phone: "",
  city: "",
  burns: "0",
  pickleball_level: "",
  housing: "",
  bike_interest: "No",
  contribution: "",
  notes: "",
};
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
it("preserves raw fields and duplicate source rows for both supported envelopes", () => {
  expect(parseSheetdbRows([row, row])).toEqual([row, row]);
  expect(parseSheetdbRows({ data: [row] })).toEqual([row]);
});
it.each([{}, { data: {} }, [null], [{ ...row, phone: { nested: "invalid" } }]])(
  "rejects malformed responses instead of inventing an empty source",
  (body) => {
    expect(() => parseSheetdbRows(body)).toThrow("malformed");
  },
);
it("omits ambiguous legacy email enrichment instead of silently using the last row", async () => {
  vi.stubEnv("SHEETDB_URL", "https://sheet.test");
  vi.stubGlobal(
    "fetch",
    vi
      .fn()
      .mockResolvedValue(
        Response.json([row, { ...row, email: "a@test.com", notes: "Different" }, { ...row, email: "other@test.com" }]),
      ),
  );
  const map = await sheetdbRowsByEmail();
  expect(map.has("a@test.com")).toBe(false);
  expect(map.has("other@test.com")).toBe(true);
});

it("preserves sparse scalar rows and records unknown cells without dropping the response", () => {
  const result = parseSheetdbRows([{ email: "only@test.com", bike_interest: false, burns: 0, notes: null }, row]);
  expect(result).toHaveLength(2);
  expect(result[0]).toMatchObject({ email: "only@test.com", bike_interest: "false", burns: "0", notes: "" });
  expect(result[0].missingFields).toContain("name");
  expect(result[0].missingFields).toContain("notes");
  expect(result[0].missingFields).not.toContain("bike_interest");
  expect(result[1]).toEqual(row);
});
it.each([
  [{}],
  [{ error: "Not source data" }],
  [{ email: "x@test.com", notes: [] }],
  [{ email: "x@test.com", burns: Infinity }],
])("rejects unrecognizable rows and malformed cells", (body) => {
  expect(() => parseSheetdbRows(Array.isArray(body) ? body : [body])).toThrow("malformed");
});
