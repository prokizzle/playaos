// @vitest-environment node
import { describe, expect, it } from "vitest";

import { extractSourceSchema, extractTableNames, parseTableColumns } from "./migration-source";

const SPEC = {
  definitions: {
    members: {
      required: ["id", "email"],
      properties: {
        id: { type: "string", format: "uuid" },
        email: { type: "string", format: "citext" },
        nickname: { type: "string" },
      },
    },
    applications: {
      required: ["id"],
      properties: { id: { type: "string", format: "uuid" }, year: { type: "integer" } },
    },
  },
};

describe("extractTableNames", () => {
  it("returns table names sorted", () => {
    expect(extractTableNames(SPEC)).toEqual(["applications", "members"]);
  });
  it("returns [] when the spec has no (or a malformed) definitions object", () => {
    expect(extractTableNames({})).toEqual([]);
    expect(extractTableNames(null)).toEqual([]);
    expect(extractTableNames("not a spec")).toEqual([]);
    expect(extractTableNames({ definitions: [] })).toEqual([]); // array, not an object map
  });
});

describe("parseTableColumns", () => {
  it("parses name/type/format, infers nullability from required, and sorts columns by name", () => {
    expect(parseTableColumns(SPEC.definitions.members)).toEqual([
      { name: "email", type: "string", format: "citext", nullable: false },
      { name: "id", type: "string", format: "uuid", nullable: false },
      { name: "nickname", type: "string", format: undefined, nullable: true },
    ]);
  });
  it("defaults a missing type to 'unknown' and treats absent required as all-nullable", () => {
    expect(parseTableColumns({ properties: { x: {} } })).toEqual([
      { name: "x", type: "unknown", format: undefined, nullable: true },
    ]);
  });
  it("returns [] for missing, array, or non-object properties", () => {
    expect(parseTableColumns({})).toEqual([]);
    expect(parseTableColumns(null)).toEqual([]);
    expect(parseTableColumns([])).toEqual([]); // array definition
    expect(parseTableColumns({ properties: ["x"] })).toEqual([]); // array properties
  });
});

describe("extractSourceSchema", () => {
  it("returns sorted tables, each with its parsed columns", () => {
    const schema = extractSourceSchema(SPEC);
    expect(schema.map((t) => t.name)).toEqual(["applications", "members"]);
    expect(schema[0].columns.map((c) => c.name)).toEqual(["id", "year"]);
    expect(schema[1].columns.find((c) => c.name === "email")?.nullable).toBe(false);
    expect(schema[1].columns.find((c) => c.name === "nickname")?.nullable).toBe(true);
  });
  it("returns [] for a spec with no definitions", () => {
    expect(extractSourceSchema(null)).toEqual([]);
  });
});
