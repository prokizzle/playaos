import { pgTable, text } from "drizzle-orm/pg-core";
import { PgDialect } from "drizzle-orm/pg-core/dialect";
import { describe, expect, it, vi } from "vitest";

import { gmailVariantOf, matchByEmail } from "./email-match";

const people = pgTable("people", { email: text("email") });
const render = (condition: ReturnType<typeof gmailVariantOf>) => new PgDialect().sqlToQuery(condition);

describe("gmailVariantOf", () => {
  // #1954 review: split_part(…, 2) reads `gmail.com` out of `name@gmail.com@invalid`, a row
  // gmailLocalKey refuses to treat as Gmail. The domain must be everything after the first `@`.
  // Verified against Postgres: the old predicate matched `ab@gmail.com@invalid`, this one does not.
  it("compares the whole remainder after the first @, not the second @-delimited part", () => {
    const { sql } = render(gmailVariantOf(people.email, "ab"));

    expect(sql).toContain(
      `substr(lower(btrim("people"."email"::text)), strpos(lower(btrim("people"."email"::text)), '@') + 1)`,
    );
    expect(sql).not.toContain(`'@', 2)`);
  });

  it("requires a non-empty local part, matching gmailLocalKey", () => {
    const { sql } = render(gmailVariantOf(people.email, "ab"));

    expect(sql).toContain(`strpos(lower(btrim("people"."email"::text)), '@') > 1`);
  });

  it("binds the local key as a parameter, never inline", () => {
    const { sql, params } = render(gmailVariantOf(people.email, "o'brien"));

    expect(params).toEqual(["o'brien"]);
    expect(sql).not.toContain("o'brien");
  });
});

describe("matchByEmail", () => {
  const isVariant = (condition: unknown) => new PgDialect().sqlToQuery(condition as never).sql.includes("strpos(");

  it("lets an exact match win without trying dot-variants", async () => {
    const lookup = vi.fn(async (condition: unknown) => (isVariant(condition) ? ["a", "b"] : ["exact"]));

    await expect(matchByEmail("a.b@gmail.com", people.email, lookup)).resolves.toEqual({
      kind: "match",
      row: "exact",
    });
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it("falls back to the dot-insensitive lookup only for Gmail addresses", async () => {
    const lookup = vi.fn(async (condition: unknown) => (isVariant(condition) ? ["variant"] : []));

    await expect(matchByEmail("a.b@gmail.com", people.email, lookup)).resolves.toEqual({
      kind: "match",
      row: "variant",
    });
    await expect(matchByEmail("a.b@example.com", people.email, lookup)).resolves.toEqual({ kind: "none" });
    expect(lookup).toHaveBeenCalledTimes(3);
  });

  it("reports several candidates as ambiguous rather than picking one", async () => {
    const lookup = vi.fn(async (condition: unknown) => (isVariant(condition) ? ["a", "b"] : []));

    await expect(matchByEmail("a.b@gmail.com", people.email, lookup)).resolves.toEqual({
      kind: "ambiguous",
      candidates: 2,
    });
  });

  it("treats duplicate exact matches as ambiguous too", async () => {
    const lookup = vi.fn(async () => ["x", "y"]);

    await expect(matchByEmail("x@example.com", people.email, lookup)).resolves.toEqual({
      kind: "ambiguous",
      candidates: 2,
    });
  });
});
