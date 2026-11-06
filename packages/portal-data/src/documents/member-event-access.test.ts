import * as schema from "@playa-os/db/schema";
import { documents } from "@playa-os/db/schema";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { describe, expect, it } from "vitest";

import { documentReadableByMember } from "./member-event-access";

describe("documentReadableByMember", () => {
  it("keeps inner tables unaliased inside a relational findFirst", () => {
    const db = drizzle.mock({ schema });
    const { sql } = db.query.documents
      .findFirst({
        columns: { id: true },
        where: and(eq(documents.orgId, "org-1"), documentReadableByMember("org-1", "profile-1")),
      })
      .toSQL();

    expect(sql).toContain('"event_participations" as member_ep');
    expect(sql).toContain("member_ep.profile_id = $");
    expect(sql).toContain('member_ep.event_id = "documents"."event_id"');
    expect(sql).not.toContain('"documents"."profile_id"');
    expect(sql).not.toContain('"documents"."status"');
  });
});
