// app/admin/applications/actions.ts
"use server";

import { revalidatePath } from "next/cache";
import * as Sentry from "@sentry/nextjs";
import { getSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import { createBookingToken } from "@/lib/playaos/scheduling";
import { listSheetdbRows } from "@/lib/sheetdb/read";
import { buildApplicationPayload } from "@/lib/playaos/application-payload";
import { listAll } from "@/lib/playaos/pagination";
import type { ApplicationStatus } from "@playaos/api-client";

type Transition = Extract<ApplicationStatus, "approved" | "rejected" | "waitlisted" | "invite_sent" | "interviewed">;

async function transition(formData: FormData, to: Transition, opts?: { rejectionReason?: string; notify?: boolean }) {
  const id = formData.get("id");
  if (typeof id !== "string" || !id) {
    throw new Error("missing application id");
  }
  const ctx = await getSession();
  if (!ctx) throw new Error("Unauthorized");

  // When inviting to interview, pre-generate the booking token so the
  // email template includes the scheduling URL. Fail hard if token
  // creation fails — the invite email is useless without the booking link.
  if (to === "invite_sent" && opts?.notify) {
    await createBookingToken(id, ctx.session.accessToken);
  }

  try {
    await playaos.admin.applications.transition(
      id,
      { to, rejectionReason: opts?.rejectionReason, notify: opts?.notify },
      { accessToken: ctx.session.accessToken },
    );
  } catch (err) {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "transition-application", to },
    });
    throw err;
  }

  revalidatePath("/admin/applications");
  revalidatePath(`/admin/applications/${id}`);
}

function readNotify(formData: FormData): boolean | undefined {
  // "on" when checked, absent when unchecked (or "false" from hidden).
  // Return undefined (not false) so the payload omits the key when unchecked
  // and PlayaOS defaults it — `notify: false` might suppress other processing.
  const v = formData.get("notify");
  return v === "on" ? true : undefined;
}

export async function approveApplication(formData: FormData) {
  return transition(formData, "approved", { notify: readNotify(formData) });
}
export async function rejectApplication(formData: FormData) {
  const reason = (formData.get("rejectionReason") as string | null)?.trim() || undefined;
  return transition(formData, "rejected", { rejectionReason: reason, notify: readNotify(formData) });
}
export async function waitlistApplication(formData: FormData) {
  return transition(formData, "waitlisted", { notify: readNotify(formData) });
}
export async function inviteToInterview(formData: FormData) {
  // Always notify on invite — the email includes the booking link from the
  // pre-generated booking token in transition().
  return transition(formData, "invite_sent", { notify: true });
}

// Unified transition action compatible with StatusTransition component.
// StatusTransition injects { id, to, currentStatus } via ActionButton params.
// Reads the target status from FormData rather than hardcoding per function.
export async function transitionApplication(formData: FormData): Promise<void> {
  const to = formData.get("to");
  if (typeof to !== "string" || !to) throw new Error("missing transition target");

  const valid: string[] = ["invite_sent", "approved", "waitlisted", "rejected"];
  if (!valid.includes(to)) throw new Error(`invalid transition: ${to}`);

  // Notify on invite (booking link is useless without the email).
  const notify = to === "invite_sent" ? true : undefined;

  return transition(formData, to as Transition, { notify });
}

// Idempotent SheetDB → PlayaOS backfill. Used during the migration window:
// the live form has been mirroring to PlayaOS since Task 16b, but SheetDB
// rows submitted BEFORE that change need to be lifted into PlayaOS so they
// show up in the admin triage view.
//
// Dedupe strategy: lowercase email. PlayaOS Application rows don't carry
// email directly — they reference a userId — so we fan out members.get(userId)
// for each existing application, build an email set, then skip any SheetDB
// row whose email is already in PlayaOS. The lookup cost (N member fetches
// per click) is acceptable for v1's <100 expected rows.
//
// Each per-row failure is Sentry-captured and counted but does NOT kill the
// loop — a single bad row shouldn't strand the rest of the backfill.
// FormData is unused but accepted so the action is callable via
// <form action={backfillFromSheetdb}> in the admin triage page.
export async function backfillFromSheetdb(_formData: FormData): Promise<void> {
  const ctx = await getSession();
  if (!ctx) throw new Error("Unauthorized");

  // Per-promise catch so SheetDB and PlayaOS failures are attributed to the
  // correct subsystem — a SheetDB outage tagged kind:"playaos" would mislead
  // incident triage. Both re-throw so the standard RSC error UI still renders.
  const [sheetdbRows, existing] = await Promise.all([
    listSheetdbRows().catch((err) => {
      Sentry.captureException(err, {
        tags: { kind: "sheetdb", op: "backfill-list" },
      });
      throw err;
    }),
    listAll((cursor) => playaos.applications.list({ cursor })).catch((err) => {
      Sentry.captureException(err, {
        tags: { kind: "playaos", op: "backfill-list" },
      });
      throw err;
    }),
  ]);

  // Resolve PlayaOS application userIds → emails so we can dedupe against
  // SheetDB rows by email. Cache by userId in case two applications share
  // a user (rare but cheap to guard).
  const memberCache = new Map<string, string | null>();
  async function emailFor(userId: string): Promise<string | null> {
    if (memberCache.has(userId)) return memberCache.get(userId) ?? null;
    try {
      const m = await playaos.members.get(userId);
      const email = m.email ? m.email.toLowerCase() : null;
      memberCache.set(userId, email);
      return email;
    } catch (err) {
      // Member lookup failure → treat as "unknown email" (worst case we
      // re-create a duplicate, which PlayaOS rejects on its own constraint).
      // Don't kill the backfill over a single 404.
      Sentry.captureException(err, {
        tags: { kind: "playaos", op: "backfill-member-lookup" },
      });
      memberCache.set(userId, null);
      return null;
    }
  }

  const existingEmails = new Set<string>();
  for (const app of existing) {
    const e = await emailFor(app.userId);
    if (e) existingEmails.add(e);
  }

  let created = 0;
  let skipped = 0;
  let failed = 0;
  for (const row of sheetdbRows) {
    const email = row.email.toLowerCase();
    if (!email) {
      skipped += 1;
      continue;
    }
    if (existingEmails.has(email)) {
      skipped += 1;
      continue;
    }
    try {
      const payload = buildApplicationPayload({
        name: row.name,
        playaName: row.playa_name,
        email: row.email,
        phone: row.phone,
        city: row.city,
        burnYears: row.burns,
        pickleballLevel: row.pickleball_level,
        housing: row.housing,
        bikeInterest: row.bike_interest,
        contribution: row.contribution,
        notes: row.notes,
      });
      await playaos.applications.create(payload);
      created += 1;
      // Prevent dupe within this same backfill run in case SheetDB has the
      // same email twice (re-submission).
      existingEmails.add(email);
    } catch (err) {
      failed += 1;
      Sentry.captureException(err, {
        tags: { kind: "playaos", op: "backfill-create" },
      });
    }
  }

  Sentry.addBreadcrumb({
    category: "playaos",
    level: "info",
    message: "backfill-from-sheetdb complete",
    data: {
      created,
      skipped,
      failed,
      totalSheetdbRows: sheetdbRows.length,
    },
  });

  revalidatePath("/admin/applications");
}
