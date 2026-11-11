/**
 * The e2e suite's one writer of the legacy annual tables (playa-0i3qp.11.5.18).
 *
 * `member_camp_years` and `camp_years` are a derived mirror (ADR-132). Since the REJECT-mode guard
 * (20261111200000_legacy_annual_write_reject.sql), an unflagged write to either raises
 * LEGACY_ANNUAL_WRITE_REJECTED, and that includes a PostgREST PATCH made with the service role.
 * Every e2e seed or reset of those rows goes through `withAnnualMirrorWrite`. It sets
 * `playaos.legacy_mirror = on` for one transaction only, the same flag the app's sanctioned writers
 * set (`flagLegacyMirrorWrite` in packages/db/src/legacy-mirror.ts).
 *
 * Specs read the camp year the seed configured (`configuredCampYearForUser`), never the clock.
 *
 * It refuses any database or Supabase URL that is not on this machine (`assertLocalUrl`): the
 * nightly run seeds the `supabase start` stack, and a developer's .env.local can point at
 * production.
 */
import postgres, { type Sql, type TransactionSql } from "postgres";

// Source import, not `@playa-os/db`: that export resolves to dist/, and the nightly seed step runs
// before any package build. scripts/generate-docs.ts imports packages/db/src the same way.
import { LEGACY_MIRROR_SETTING } from "../../packages/db/src/legacy-mirror";

const LOCAL_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/** Throw unless `url` points at this machine, so an e2e seed or reset can never write to a remote project. */
export function assertLocalUrl(url: string, name: string): void {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    throw new Error(`${name} is not a valid URL`);
  }
  if (!LOCAL_HOSTS.has(host)) {
    throw new Error(`${name} points at ${host}; e2e seeding only runs against a local Supabase stack (supabase start)`);
  }
}

export type AttendanceResponse = "attending" | "not_attending" | "undecided" | null;

/** A one-connection client on DATABASE_URL. The caller ends it with `sql.end()`. */
export function openSeedDb(databaseUrl = process.env.DATABASE_URL): Sql {
  if (!databaseUrl) throw new Error("DATABASE_URL missing - check .env.local");
  assertLocalUrl(databaseUrl, "DATABASE_URL");
  return postgres(databaseUrl, { max: 1 });
}

/** Run `write` in one transaction flagged as a sanctioned legacy annual write. */
export async function withAnnualMirrorWrite<T>(sql: Sql, write: (tx: TransactionSql) => Promise<T>): Promise<T> {
  const result = await sql.begin(async (tx) => {
    await tx`SELECT set_config(${LEGACY_MIRROR_SETTING}, 'on', true)`;
    return write(tx);
  });
  return result as T;
}

/**
 * The active camp year of the user's org: the year the seed configured. `userId` is a profile id or
 * a Supabase user id (the auth fixtures key users by the latter). Throws when no year is active.
 */
export async function configuredCampYearForUser(sql: Sql, userId: string): Promise<number> {
  const rows = await sql<{ year: number }[]>`
    SELECT cy.year
    FROM camp_years cy
    JOIN profiles p ON p.org_id = cy.org_id
    WHERE (p.id = ${userId} OR p.supabase_user_id = ${userId}) AND cy.status = 'active'
    LIMIT 1
  `;
  const year = rows[0]?.year;
  if (year === undefined) {
    throw new Error(`No active camp year for user ${userId}'s org - run pnpm tsx e2e/scripts/seed-supabase-users.ts`);
  }
  return year;
}

/**
 * Set one member's attendance answer for a camp year (the attendance-gate reset in the smoke spec).
 *
 * The member gate reads the event participation (`getMemberEventReadiness`), not the mirror. When
 * the year has a main event (`legacy_camp_year_details`, as `findMainEvents` resolves it), this sets
 * that event's participation and keeps the annual mirror in step, in one flagged transaction. An
 * annual-only org (no main event) gets the mirror write alone. More than one main event is an error.
 */
export async function setMemberAttendance(
  sql: Sql,
  input: { profileId: string; year: number; attendance: AttendanceResponse },
): Promise<void> {
  await withAnnualMirrorWrite(sql, async (tx) => {
    const mirror = await tx<{ orgId: string }[]>`
      UPDATE member_camp_years
      SET attendance_response = ${input.attendance}, updated_at = NOW()
      WHERE user_id = ${input.profileId} AND year = ${input.year}
      RETURNING org_id AS "orgId"
    `;
    const orgId = mirror[0]?.orgId;
    if (!orgId) {
      throw new Error(`No member_camp_years row for profile ${input.profileId} in ${input.year} - re-run the seed`);
    }

    const mainEvents = await tx<{ eventId: string }[]>`
      SELECT event_id AS "eventId"
      FROM legacy_camp_year_details
      WHERE org_id = ${orgId} AND source_year = ${input.year}
      LIMIT 2
    `;
    if (mainEvents.length > 1) throw new Error(`Camp year ${input.year} has more than one main event`);
    const eventId = mainEvents[0]?.eventId;
    if (!eventId) return;

    const participation = await tx`
      UPDATE event_participations
      SET attendance_response = ${input.attendance}, updated_at = NOW(), fields_updated_at = NOW()
      WHERE org_id = ${orgId} AND event_id = ${eventId} AND profile_id = ${input.profileId}
      RETURNING id
    `;
    if (participation.length === 0) {
      throw new Error(
        `No event participation for profile ${input.profileId} in main event ${eventId} - re-run the seed`,
      );
    }
  });
}
