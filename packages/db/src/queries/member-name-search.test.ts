import { PgDialect } from "drizzle-orm/pg-core";
import { expect, it } from "vitest";

import { profiles } from "../schema/schema";
import { escapeLikePattern, memberNameSearch } from "./member-name-search";

it("escapes literal LIKE wildcards and escape characters", () => {
  expect(escapeLikePattern("100%_\\")).toBe("100\\%\\_\\\\");
});
it("binds query-first normalized word similarity and preserves the literal substring alternative", () => {
  const query = new PgDialect().sqlToQuery(memberNameSearch(profiles.name, "José%_\\"));
  expect(query.sql).toContain(
    'strpos(lower(public.immutable_unaccent("profiles"."name")), lower(public.immutable_unaccent($1))) > 0',
  );
  expect(query.sql).toContain(
    'public.word_similarity(lower(public.immutable_unaccent($2)), lower(public.immutable_unaccent("profiles"."name"))) > 0.3',
  );
  expect(query.params).toEqual(["José%_\\", "José%_\\"]);
  expect(query.sql).not.toContain("José");
  expect(query.sql).not.toContain("LIKE");
});

it.each(["％", "＿", "＼"])("keeps normalized punctuation %s out of wildcard syntax", (value) => {
  const query = new PgDialect().sqlToQuery(memberNameSearch(profiles.name, value));
  expect(query.sql).toContain("strpos(");
  expect(query.sql).not.toContain("LIKE");
  expect(query.params).toEqual([value, value]);
});
