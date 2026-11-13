// @vitest-environment node

import * as schema from "@playa-os/db/schema";
import { sql as dsql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { randomUUID } from "node:crypto";

vi.mock("server-only", () => ({}));
vi.mock("../notifications/logistics", () => ({ notifyAdminsOfMemberChange: vi.fn() }));
vi.mock("./share-listing", () => ({ createShelterShareListing: vi.fn().mockResolvedValue(null) }));
vi.mock("../email/client", () => ({ sendEmail: vi.fn().mockResolvedValue(undefined) }));

/**
 * Archive races for member shelter writes against an isolated local Postgres (playa-0i3qp.11.2.33,
 * ADR-132: archived events are read-only, cleanup included).
 *
 * Each writer locks its own row, then holds the event FOR SHARE until commit. Archiving takes only the
 * event row FOR UPDATE, so the two serialize on that one row: an archive waits for a join in flight,
 * and a leave started during an archive waits and then is refused.
 */
const databaseUrl = process.env.DATABASE_URL;
const requested = process.env.REQUIRE_EVENT_ARCHIVE_WRITE_TESTS === "1";
const localDatabase = (() => {
  try {
    return ["localhost", "127.0.0.1", "[::1]"].includes(new URL(databaseUrl ?? "").hostname);
  } catch {
    return false;
  }
})();
if (requested && (!databaseUrl || !localDatabase)) {
  throw new Error("Set REQUIRE_EVENT_ARCHIVE_WRITE_TESTS=1 only with an isolated local Supabase database");
}
const enabled = requested && !!databaseUrl && localDatabase;
const client = enabled && databaseUrl ? postgres(databaseUrl, { max: 4, prepare: false }) : null;
const db = client ? drizzle(client, { schema }) : null;

const { joinShelter, leaveShelter } = await import("./membership");
const { createOwnedShelter } = await import("./owner");
const { requestPayerShelter } = await import("./payer-requests");
const { registerForEvent } = await import("../members/event-registration");
const { applyAdminShelterOperation } = await import("./admin-operations");
const { createShelterChecked } = await import("./create-checked");
const { assignMemberToShelterChecked, updateMemberShelterStatusChecked, updateShelterFields } = await import(
  "./api-writes"
);

const ids = {
  org: randomUUID(),
  event: randomUUID(),
  owner: randomUUID(),
  member: randomUUID(),
  /** Creates a shelter inviting `member`; owns no shelter of its own. */
  creator: randomUUID(),
  shelter: randomUUID(),
};

function sql() {
  if (!client) throw new Error("DATABASE_URL must point at an isolated local Supabase database");
  return client;
}

function database() {
  if (!db) throw new Error("no database");
  return db as unknown as Parameters<typeof joinShelter>[0]["db"];
}

/** Resolve once another backend is blocked by `blockerPid`. */
async function waitForBlockedBy(blockerPid: number, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql()<{ waiting: number }[]>`
      SELECT count(*)::int AS waiting FROM pg_stat_activity
      WHERE ${blockerPid}::int = ANY(pg_blocking_pids(pid))`;
    if ((row?.waiting ?? 0) > 0) return;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("Second transaction never blocked on the first one's lock");
}

async function memberAssignment(): Promise<{ id: string; status: string } | undefined> {
  const [row] = await sql()<{ id: string; status: string }[]>`
    SELECT id, status FROM public.shelter_assignments
    WHERE org_id = ${ids.org} AND shelter_id = ${ids.shelter} AND user_id = ${ids.member}`;
  return row;
}

async function eventStatus(): Promise<string | undefined> {
  const [row] = await sql()<{ status: string }[]>`
    SELECT status FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event}`;
  return row?.status;
}

describe.skipIf(!enabled)("member shelter writes against an archive (playa-0i3qp.11.2.33)", () => {
  beforeAll(async () => {
    await sql().begin(async (tx) => {
      await tx`INSERT INTO public.organizations (id, name, slug, preset) VALUES (${ids.org}, 'Shelter Archive Camp', ${`shelter-archive-${ids.org}`}, 'theme_camp')`;
      for (const id of [ids.owner, ids.member, ids.creator]) {
        await tx`INSERT INTO public.profiles (id, org_id, referral_code, role, status)
          VALUES (${id}, ${ids.org}, ${id.slice(0, 8)}, 'member', 'active')`;
      }
      await tx`INSERT INTO public.events (id, org_id, slug, name, status, start_date, end_date, timezone, preset)
        VALUES (${ids.event}, ${ids.org}, 'shelter-archive', 'Shelter Archive', 'published', '2099-08-25', '2099-09-02', 'America/Denver', 'theme_camp')`;
      for (const id of [ids.owner, ids.member, ids.creator]) {
        await tx`INSERT INTO public.event_participations (org_id, event_id, profile_id, status, attendance_response)
          VALUES (${ids.org}, ${ids.event}, ${id}, 'confirmed', 'attending')`;
      }
      await tx`INSERT INTO public.shelters (id, org_id, event_id, owner_user_id, shelter_type, name, max_occupants)
        VALUES (${ids.shelter}, ${ids.org}, ${ids.event}, ${ids.owner}, 'tent', 'Race Tent', 4)`;
    });
  });

  beforeEach(async () => {
    await sql()`UPDATE public.events SET status = 'published', archived_at = NULL WHERE org_id = ${ids.org} AND id = ${ids.event}`;
    await sql()`DELETE FROM public.shelter_assignments WHERE org_id = ${ids.org}`;
    await sql()`DELETE FROM public.shelter_payer_requests WHERE org_id = ${ids.org}`;
    await sql()`DELETE FROM public.shelters WHERE org_id = ${ids.org} AND owner_user_id = ${ids.creator}`;
  });

  afterAll(async () => {
    if (!client) return;
    await client.begin(async (tx) => {
      await tx`DELETE FROM public.shelter_assignments WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shelter_payer_requests WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.shelters WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.camp_participation_details WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.event_participations WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.events WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.profiles WHERE org_id = ${ids.org}`;
      await tx`DELETE FROM public.organizations WHERE id = ${ids.org}`;
    });
    await client.end();
  });

  it("makes a join started during an archive wait, then refuses it as read-only", async () => {
    let join: ReturnType<typeof joinShelter> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
      join = joinShelter({
        db: database(),
        hideDrafts: false,
        orgId: ids.org,
        userId: ids.member,
        shelterId: ids.shelter,
      });
      await waitForBlockedBy(pid);
    });

    expect(await join).toEqual({ ok: false, code: "read_only", error: "This event is archived and read-only" });
    expect(await memberAssignment()).toBeUndefined();
  });

  it("makes a leave started during an archive wait, then refuses it, so the place stays", async () => {
    await sql()`INSERT INTO public.shelter_assignments (org_id, event_id, shelter_id, user_id, is_owner, status)
      VALUES (${ids.org}, ${ids.event}, ${ids.shelter}, ${ids.member}, false, 'confirmed')`;
    const assignment = await memberAssignment();
    expect(assignment).toBeDefined();

    let leave: ReturnType<typeof leaveShelter> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
      leave = leaveShelter({
        db: database(),
        hideDrafts: false,
        orgId: ids.org,
        userId: ids.member,
        assignmentId: assignment?.id ?? "",
      });
      await waitForBlockedBy(pid);
    });

    expect(await leave).toEqual({ ok: false, code: "read_only", error: "This event is archived and read-only" });
    expect(await memberAssignment()).toMatchObject({ status: "confirmed" });
  });

  it("makes an archive wait for a join in flight, so the join commits on a writable event", async () => {
    if (!db) throw new Error("no database");
    let archive: Promise<unknown> | undefined;
    // An outer transaction keeps the join's locks (its own transaction runs as a savepoint) until it
    // commits, so the archive can be started while the join is still in flight.
    await db.transaction(async (outer) => {
      const [{ pid }] = (await outer.execute(dsql`SELECT pg_backend_pid() AS pid`)) as unknown as { pid: number }[];
      const result = await joinShelter({
        db: outer as unknown as Parameters<typeof joinShelter>[0]["db"],
        hideDrafts: false,
        orgId: ids.org,
        userId: ids.member,
        shelterId: ids.shelter,
      });
      expect(result).toMatchObject({ ok: true });
      // A postgres.js query is lazy: `.then` sends it now, on another connection.
      archive =
        sql()`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`.then(
          (rows) => rows,
        );
      await waitForBlockedBy(pid);
    });
    await archive;

    expect(await memberAssignment()).toMatchObject({ status: "pending" });
    expect(await eventStatus()).toBe("archived");
  });

  /** The creator's event shelter inviting `member`, in its own transaction. */
  function createInvitingMember() {
    return createOwnedShelter(
      { orgId: ids.org, userId: ids.creator },
      {
        eventId: ids.event,
        shelterType: "tent",
        maxOccupants: 2,
        // A tent is a dimensioned type: the create validates all three.
        shelterLengthFt: 10,
        shelterWidthFt: 10,
        shelterHeightFt: 7,
        mateUserIds: [ids.member],
      },
    );
  }

  /**
   * The eligibility query locks the invitee's participation FOR SHARE. Registration holds the event
   * FOR UPDATE before it locks that participation. Run without an event lock first, the create would
   * hold the participation and wait for the event while registration waits for the participation: a
   * deadlock (40P01). The create now takes the event FOR SHARE first (event-row-lock-order.md).
   */
  it("locks the event before an invitee's participation, so the invitee's registration is never deadlocked", async () => {
    let create: ReturnType<typeof createInvitingMember> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`SET LOCAL lock_timeout = '3s'`;
      // Registration's locks for the invitee, up to its participation: org, profile, event FOR UPDATE.
      await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
      await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.member} FOR UPDATE`;
      await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
      create = createInvitingMember();
      create.catch(() => undefined);
      await waitForBlockedBy(pid);
      // Registration's next lock. The create waits on the invitee's profile and holds no event or
      // participation lock yet.
      await tx`SELECT id FROM public.event_participations
        WHERE org_id = ${ids.org} AND event_id = ${ids.event} AND profile_id = ${ids.member} FOR NO KEY UPDATE`;
    });

    await expect(create).resolves.toMatchObject({ shelterId: expect.any(String) });
  });

  it("runs the invitee's real registration alongside the create without a deadlock (5 rounds)", async () => {
    for (let round = 0; round < 5; round++) {
      await sql()`DELETE FROM public.shelter_assignments WHERE org_id = ${ids.org}`;
      await sql()`DELETE FROM public.shelters WHERE org_id = ${ids.org} AND owner_user_id = ${ids.creator}`;
      const [registered, created] = await Promise.allSettled([
        registerForEvent({ orgId: ids.org, profileId: ids.member, eventId: ids.event }),
        createInvitingMember(),
      ]);
      expect(registered, `round ${round}`).toMatchObject({ status: "fulfilled" });
      expect(created, `round ${round}`).toMatchObject({ status: "fulfilled" });
    }
  });

  /**
   * A registration holds its member's profile FOR UPDATE and then waits for the event FOR UPDATE.
   * The shelter assignment insert takes that profile FOR KEY SHARE through its foreign key. A writer
   * that already held the event FOR SHARE by then deadlocked with the registration (40P01). Each one
   * now locks every profile it references, in id order, before the shelter and the event.
   */
  async function holdProfileThenEvent(profileId: string, start: () => Promise<unknown>) {
    let work: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`SET LOCAL lock_timeout = '3s'`;
      // Registration's first locks: the org, then the member's profile.
      await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
      await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${profileId} FOR UPDATE`;
      work = start();
      work.catch(() => undefined);
      await waitForBlockedBy(pid);
      // Registration's next lock. The writer waits on the profile and holds no event lock, so this is
      // granted at once.
      await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
    });
    // Wrapped, so the caller's await does not unwrap the writer's promise.
    return { work: work as Promise<unknown> };
  }

  it("locks an invitee's profile before the event in an event shelter create", async () => {
    const create = await holdProfileThenEvent(ids.member, () => createInvitingMember());
    await expect(create.work).resolves.toMatchObject({ shelterId: expect.any(String) });
  });

  it("locks the joining member's profile before the shelter and the event in a join", async () => {
    const join = await holdProfileThenEvent(ids.member, () =>
      joinShelter({
        db: database(),
        hideDrafts: false,
        orgId: ids.org,
        userId: ids.member,
        shelterId: ids.shelter,
        eventId: ids.event,
      }),
    );
    await expect(join.work).resolves.toMatchObject({ ok: true });
  });

  /**
   * An admin member edit holds the org FOR UPDATE and then locks the member's profile. These writers
   * lock profiles and later insert a row whose `org_id` foreign key takes the org FOR KEY SHARE. Taken
   * that late, the writer holds the profile and waits for the org while the edit waits for the profile:
   * a deadlock (40P01). Each writer now takes the org first, so it waits holding nothing
   * (event-row-lock-order.md).
   */
  async function holdOrgThenProfile(profileId: string, start: () => Promise<unknown>) {
    let work: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`SET LOCAL lock_timeout = '3s'`;
      await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR UPDATE`;
      work = start();
      work.catch(() => undefined);
      await waitForBlockedBy(pid);
      // The writer is queued on the org and holds no profile lock, so this is granted at once.
      await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${profileId} FOR UPDATE`;
    });
    // Wrapped, so the caller's await does not unwrap the writer's promise.
    return { work: work as Promise<unknown> };
  }

  it("takes the org before the owner's profile in an event shelter create", async () => {
    const create = await holdOrgThenProfile(ids.creator, () => createInvitingMember());
    await expect(create.work).resolves.toMatchObject({ shelterId: expect.any(String) });
  });

  it("takes the org before the members' profiles in an event payer request", async () => {
    // The payer owns no shelter on the event, so the request reaches its insert.
    const request = await holdOrgThenProfile(ids.member, () =>
      requestPayerShelter({
        orgId: ids.org,
        userId: ids.member,
        payerUserId: ids.creator,
        year: 2099,
        eventId: ids.event,
      }),
    );
    await expect(request.work).resolves.toMatchObject({ ok: true, value: { existingShelterId: null } });
  });
  /**
   * Admin shelter writers (PR3 of .11.2.33). An assignment status update leaves `user_id` unchanged,
   * so Postgres runs no foreign-key check on it and takes no lock on the member's profile. Approving
   * therefore needs no profile lock before the shelter and the event, even while that member's
   * registration holds the profile FOR UPDATE (event-row-lock-order.md).
   */
  it("approves a member's assignment while their registration holds the profile, without waiting on it", async () => {
    await sql()`INSERT INTO public.shelter_assignments (org_id, event_id, shelter_id, user_id, is_owner, status)
      VALUES (${ids.org}, ${ids.event}, ${ids.shelter}, ${ids.member}, false, 'pending')`;
    const assignment = await memberAssignment();
    expect(assignment).toBeDefined();

    await sql().begin(async (tx) => {
      await tx`SET LOCAL lock_timeout = '3s'`;
      // Registration's first locks for the member: the org, then the profile FOR UPDATE.
      await tx`SELECT id FROM public.organizations WHERE id = ${ids.org} FOR KEY SHARE`;
      await tx`SELECT id FROM public.profiles WHERE org_id = ${ids.org} AND id = ${ids.member} FOR UPDATE`;
      // The approve runs on another connection. It must commit while the profile is held: a profile
      // lock in its path would leave it waiting here until the timeout.
      const approve = applyAdminShelterOperation(
        ids.org,
        { action: "approve", assignmentId: assignment?.id ?? "" },
        { eventId: ids.event },
      );
      const timeout = new Promise((_resolve, reject) =>
        setTimeout(() => reject(new Error("approve waited on the held profile")), 3_000),
      );
      await expect(Promise.race([approve, timeout])).resolves.toEqual({ success: true });
      // Registration's next lock: granted at once, because the approve has committed.
      await tx`SELECT id FROM public.events WHERE org_id = ${ids.org} AND id = ${ids.event} FOR UPDATE`;
    });

    expect(await memberAssignment()).toMatchObject({ status: "confirmed" });
  });

  it("makes an admin shelter placement started during an archive wait, then refuses it as read-only", async () => {
    let placement: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
      placement = applyAdminShelterOperation(
        ids.org,
        { action: "placement", shelterId: ids.shelter, mapX: 3, mapY: 4 },
        { eventId: ids.event },
      );
      placement.catch(() => undefined);
      await waitForBlockedBy(pid);
    });

    await expect(placement).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    const [row] = await sql()<{ mapX: number | null }[]>`
      SELECT map_x AS "mapX" FROM public.shelters WHERE org_id = ${ids.org} AND id = ${ids.shelter}`;
    expect(row?.mapX).toBeNull();
  });

  /**
   * REST `/api/v1/shelters` writes (playa-0i3qp.11.2.34). Each runs on its own transaction through
   * `shelters/api-writes.ts`: the route's write-mode scope is only a fast-fail, so an archive that
   * lands after it must still refuse the write.
   */
  async function duringArchive(start: () => Promise<unknown>) {
    let work: Promise<unknown> | undefined;
    await sql().begin(async (tx) => {
      const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`;
      await tx`UPDATE public.events SET status = 'archived' WHERE org_id = ${ids.org} AND id = ${ids.event}`;
      work = start();
      work.catch(() => undefined);
      await waitForBlockedBy(pid);
    });
    // Wrapped, so the caller's await does not unwrap the writer's promise.
    return { work: work as Promise<unknown> };
  }

  it("makes a REST shelter PATCH started during an archive wait, then refuses it", async () => {
    const patch = await duringArchive(() =>
      updateShelterFields(ids.org, ids.shelter, { name: "Renamed Tent" }, { eventId: ids.event }),
    );

    await expect(patch.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    const [row] = await sql()<{ name: string | null }[]>`
      SELECT name FROM public.shelters WHERE org_id = ${ids.org} AND id = ${ids.shelter}`;
    expect(row?.name).toBe("Race Tent");
  });

  it("makes a REST shelter assign started during an archive wait, then refuses it", async () => {
    const assign = await duringArchive(() =>
      assignMemberToShelterChecked(ids.org, ids.shelter, ids.member, { eventId: ids.event }),
    );

    await expect(assign.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(await memberAssignment()).toBeUndefined();
  });

  it("makes a REST assignment status update started during an archive wait, then refuses it", async () => {
    await sql()`INSERT INTO public.shelter_assignments (org_id, event_id, shelter_id, user_id, is_owner, status)
      VALUES (${ids.org}, ${ids.event}, ${ids.shelter}, ${ids.member}, false, 'pending')`;

    const update = await duringArchive(() =>
      updateMemberShelterStatusChecked(ids.org, ids.member, ids.shelter, "confirmed", { eventId: ids.event }),
    );

    await expect(update.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(await memberAssignment()).toMatchObject({ status: "pending" });
  });

  it("locks the member's profile before the shelter and the event in a REST assign", async () => {
    const assign = await holdProfileThenEvent(ids.member, () =>
      assignMemberToShelterChecked(ids.org, ids.shelter, ids.member, { eventId: ids.event }),
    );

    await expect(assign.work).resolves.toMatchObject({ assignment: { userId: ids.member } });
    expect(await memberAssignment()).toMatchObject({ status: "confirmed" });
  });

  /** The REST and MCP shelter create (playa-0i3qp.11.2.43), owned by `creator`, whom beforeEach cleans up. */
  const createForCreator = () =>
    createShelterChecked(ids.org, { ownerUserId: ids.creator, shelterType: "tent", year: 2099, eventId: ids.event });

  async function creatorShelters(): Promise<number> {
    const [row] = await sql()<{ count: number }[]>`
      SELECT count(*)::int AS count FROM public.shelters WHERE org_id = ${ids.org} AND owner_user_id = ${ids.creator}`;
    return row?.count ?? 0;
  }

  it("makes a REST/MCP shelter create started during an archive wait, then refuses it", async () => {
    const create = await duringArchive(createForCreator);

    await expect(create.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(await creatorShelters()).toBe(0);
  });

  /**
   * The create's insert takes the owner FOR KEY SHARE through `owner_user_id`. It locks the owner
   * before the event, so with a registration holding the owner's profile it waits holding nothing,
   * and the registration's event FOR UPDATE is granted at once. Locked after the event, the two would
   * deadlock (40P01).
   */
  it("locks the owner's profile before the event in a REST/MCP shelter create", async () => {
    const create = await holdProfileThenEvent(ids.creator, createForCreator);

    await expect(create.work).resolves.toMatchObject({ ownerUserId: ids.creator });
    expect(await creatorShelters()).toBe(1);
  });

  /**
   * MCP's year-only create stores an annual row (no event_id) for a year with one event, but names
   * that event as `writableEventId`, so an archive committed after the resolve still refuses it.
   */
  it("makes a year-only annual shelter create started during an archive of the year's event wait, then refuses it", async () => {
    const create = await duringArchive(() =>
      createShelterChecked(
        ids.org,
        { ownerUserId: ids.creator, shelterType: "tent", year: 2099, eventId: null },
        { writableEventId: ids.event },
      ),
    );

    await expect(create.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(await creatorShelters()).toBe(0);
  });

  async function creatorAssignments(): Promise<number> {
    const [row] = await sql()<{ count: number }[]>`
      SELECT count(*)::int AS count FROM public.shelter_assignments WHERE org_id = ${ids.org} AND user_id = ${ids.creator}`;
    return row?.count ?? 0;
  }

  /** The portal member POST's hooks (playa-0i3qp.11.2.25): checks before the insert, the owner row after. */
  const createWithOwnerRow = (afterOwnerRow?: () => void) => {
    const ran: string[] = [];
    const work = createShelterChecked(
      ids.org,
      { ownerUserId: ids.creator, shelterType: "tent", year: 2099, eventId: ids.event },
      {
        beforeInsert: async () => {
          ran.push("before");
        },
        afterInsert: async (tx, shelter) => {
          ran.push("after");
          await tx.insert(schema.shelterAssignments).values({
            orgId: ids.org,
            eventId: ids.event,
            shelterId: shelter.id,
            userId: ids.creator,
            isOwner: true,
            status: "confirmed",
          });
          afterOwnerRow?.();
        },
      },
    );
    return { ran, work };
  };

  it("runs no hook and writes no shelter or owner row when an archive lands first", async () => {
    let ran: string[] = [];
    const create = await duringArchive(() => {
      const started = createWithOwnerRow();
      ran = started.ran;
      return started.work;
    });

    await expect(create.work).rejects.toMatchObject({ code: "EVENT_READ_ONLY" });
    expect(ran).toEqual([]);
    expect(await creatorShelters()).toBe(0);
    expect(await creatorAssignments()).toBe(0);
  });

  it("rolls the shelter back with its owner row when an after-insert hook throws", async () => {
    const { ran, work } = createWithOwnerRow(() => {
      throw new Error("fee refused");
    });

    await expect(work).rejects.toThrow("fee refused");
    expect(ran).toEqual(["before", "after"]);
    expect(await creatorShelters()).toBe(0);
    expect(await creatorAssignments()).toBe(0);
  });

  it("finds an owner sent as an uppercase id and creates the shelter", async () => {
    const row = await createShelterChecked(ids.org, {
      ownerUserId: ids.creator.toUpperCase(),
      shelterType: "tent",
      year: 2099,
      eventId: ids.event,
    });

    expect(row).toMatchObject({ ownerUserId: ids.creator });
    expect(await creatorShelters()).toBe(1);
  });
});
