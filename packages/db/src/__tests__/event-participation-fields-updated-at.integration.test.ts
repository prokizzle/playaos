// @vitest-environment node

import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

/**
 * `event_participations.fields_updated_at` moves only when a field the ADR-128 annual carry compares
 * changes (attendance_response, arrival_date, departure_date), never on a status-only update
 * (playa-0i3qp.11.60). Runs only against an isolated local Supabase database: set
 * REQUIRE_PARTICIPATION_WRITER_TESTS=1.
 */
import { randomUUID } from "node:crypto";

const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_PARTICIPATION_WRITER_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_PARTICIPATION_WRITER_TESTS=1 only with an isolated local Supabase database");
}
const client = requested && databaseUrl && localDatabase ? postgres(databaseUrl, { max: 2, prepare: false }) : null;

const org = randomUUID();
const event = randomUUID();
const member = randomUUID();
const participation = randomUUID();
/** A stamp well in the past, so any move by the trigger (to now()) is unmistakable. */
const OLD = "2020-01-01T00:00:00+00:00";

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

async function stamps() {
  const [row] = await sql()<{ fields: string; updated: string }[]>`
    SELECT fields_updated_at::text AS fields, updated_at::text AS updated
    FROM public.event_participations WHERE id = ${participation}`;
  if (!row) throw new Error("participation missing");
  return row;
}

describe.skipIf(!client)("event_participations.fields_updated_at — isolated local Supabase", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug) VALUES (${org}, 'Stamp Camp', ${`stamp-${org}`})`;
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone)
        VALUES (${event}, ${org}, 'stamp-event', 'Stamp Event', 'published', '2052-08-24', '2052-08-30', 'UTC')`;
      await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
        VALUES (${member}, ${org}, ${member.slice(0, 12)}, 'member', 'active')`;
      await tx`INSERT INTO public.event_participations (id, org_id, event_id, profile_id, status, attendance_response)
        VALUES (${participation}, ${org}, ${event}, ${member}, 'pending', 'undecided')`;
    });
  });

  beforeEach(async () => {
    // Pin the stamp in the past. The trigger keeps OLD's value on any write that changes no carried
    // field, so it is set by changing a field and then putting the field back with the stamp disabled.
    await sql().begin(async (tx) => {
      await tx`ALTER TABLE public.event_participations DISABLE TRIGGER event_participations_fields_updated_at`;
      await tx`UPDATE public.event_participations
        SET status = 'pending', attendance_response = 'undecided', arrival_date = NULL, departure_date = NULL,
          fields_updated_at = ${OLD}
        WHERE id = ${participation}`;
      await tx`ALTER TABLE public.event_participations ENABLE TRIGGER event_participations_fields_updated_at`;
    });
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.event_participations WHERE org_id = ${org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${org}`;
    });
    await client.end();
  });

  it("leaves the stamp alone on a status-only update, while updated_at still moves", async () => {
    const before = await stamps();

    await sql()`UPDATE public.event_participations SET status = 'confirmed', decided_at = now() WHERE id = ${participation}`;

    const after = await stamps();
    expect(Date.parse(after.fields)).toBe(Date.parse(OLD));
    expect(Date.parse(after.updated)).toBeGreaterThan(Date.parse(before.updated));
  });

  it("keeps the stamp when a write sets it explicitly without changing a carried field", async () => {
    await sql()`UPDATE public.event_participations SET status = 'waitlisted', fields_updated_at = now() WHERE id = ${participation}`;

    expect(Date.parse((await stamps()).fields)).toBe(Date.parse(OLD));
  });

  it("keeps the stamp when a carried field is rewritten with its current value", async () => {
    await sql()`UPDATE public.event_participations SET attendance_response = 'undecided' WHERE id = ${participation}`;

    expect(Date.parse((await stamps()).fields)).toBe(Date.parse(OLD));
  });

  it.each([
    ["attendance_response", "attending"],
    ["arrival_date", "2052-08-24"],
    ["departure_date", "2052-08-30"],
  ] as const)("moves the stamp when %s changes", async (column, value) => {
    const db = sql();
    await db`UPDATE public.event_participations SET ${db(column)} = ${value} WHERE id = ${participation}`;

    expect(Date.parse((await stamps()).fields)).toBeGreaterThan(Date.parse(OLD));
  });

  it("stamps a new row with the insert time", async () => {
    const [row] = await sql()<{ fresh: boolean }[]>`
      SELECT fields_updated_at = created_at AS fresh FROM public.event_participations WHERE id = ${participation}`;
    // The fixture row was re-stamped in beforeEach; a fresh insert takes the column default instead.
    const id = randomUUID();
    const other = randomUUID();
    await sql()`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
      VALUES (${other}, ${org}, ${other.slice(0, 12)}, 'member', 'active')`;
    const [inserted] = await sql()<{ fresh: boolean }[]>`
      INSERT INTO public.event_participations (id, org_id, event_id, profile_id)
      VALUES (${id}, ${org}, ${event}, ${other})
      RETURNING fields_updated_at = created_at AS fresh`;

    expect(row?.fresh).toBe(false);
    expect(inserted?.fresh).toBe(true);
  });
});
