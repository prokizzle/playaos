import { describe, expect, it } from "vitest";

import { memberDetailHref } from "./member-detail-href";
import { createColumns } from "./members-columns";

describe("memberDetailHref (#2352 review)", () => {
  it("carries an event token as ?scope=", () => {
    expect(memberDetailHref("m1", "11111111-1111-4111-8111-111111111111")).toBe(
      "/admin/members/m1?scope=11111111-1111-4111-8111-111111111111",
    );
  });

  it("encodes an annual token", () => {
    expect(memberDetailHref("m1", "annual:2031")).toBe("/admin/members/m1?scope=annual%3A2031");
  });

  it("links bare when the table rendered no scope", () => {
    expect(memberDetailHref("m1", null)).toBe("/admin/members/m1");
  });
});

describe("createColumns name link", () => {
  it("links to the detail page in the table's scope", () => {
    const name = createColumns([], [], "event-a").find((c) => "accessorKey" in c && c.accessorKey === "name");
    const cell = name?.cell as (ctx: { row: { original: { id: string; name: string } } }) => {
      props: { href: string };
    };
    expect(cell({ row: { original: { id: "m1", name: "Ada" } } }).props.href).toBe("/admin/members/m1?scope=event-a");
  });
});
