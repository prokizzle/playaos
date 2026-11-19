import { describe, expect, it } from "vitest";

import { insertedEntries } from "./migration-id-map-write";

const UPPER = "0F8FAD5B-D9CB-469F-A165-70867728950E";
const LOWER = UPPER.toLowerCase();

describe("insertedEntries", () => {
  it("maps an upper-case uuid source id to the lowercase id RETURNING gave back", () => {
    const entries = insertedEntries({ mapKey: "members", entries: [{ sourceUuid: "s1", targetId: UPPER }] }, [LOWER]);
    expect(entries).toEqual([{ sourceTable: "members", sourceUuid: "s1", targetId: LOWER }]);
  });

  it("records nothing for a row that was not inserted", () => {
    expect(insertedEntries({ mapKey: "members", entries: [{ sourceUuid: "s1", targetId: UPPER }] }, [])).toEqual([]);
  });

  it("matches a non-uuid id exactly, not case-insensitively", () => {
    const idMap = { mapKey: "codes", entries: [{ sourceUuid: "s1", targetId: "ABC" }] };
    expect(insertedEntries(idMap, ["abc"])).toEqual([]);
    expect(insertedEntries(idMap, ["ABC"])).toEqual([{ sourceTable: "codes", sourceUuid: "s1", targetId: "ABC" }]);
  });
});
