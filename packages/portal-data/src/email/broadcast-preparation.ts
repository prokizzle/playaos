import type { Tx } from "@playa-os/db";
import { dbAdmin } from "@playa-os/db/client";
import { type BroadcastPreparationData, emailBroadcastRecipients, emailBroadcasts } from "@playa-os/db/schema/email";
import { profiles as profileTable } from "@playa-os/db/schema/profiles";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { isDemoMode } from "../demo-mode";
import { EmailAdminError } from "./admin-delivery";
import { marketingContext } from "./marketing-context";
import { enqueueResend } from "./resend-client";

const BATCH_SIZE = 20;
const CALL_TIMEOUT_MS = 10_000;
const SEND_RECONCILE_DELAY_MS = 120_000;
const preparationDataSchema = z.object({
  html: z.string(),
  text: z.string(),
  from: z.string().min(1),
  replyTo: z.string().optional(),
  name: z.string().min(1),
  segmentId: z.string().optional(),
  providerBroadcastId: z.string().optional(),
  sendStartedAt: z.string().datetime().optional(),
});

class PreparationDeadline extends Error {
  constructor(public requestStarted = false) {
    super("Broadcast preparation reached its request budget");
  }
}
class ProviderError extends Error {
  constructor(public statusCode: number | null | undefined) {
    super(`Resend request failed (${statusCode ?? "transport"})`);
  }
}

/** Bounds queue wait and network I/O. A cancelled queued callback cannot start a later request. */
async function providerCall<T>(deadlineAt: number, fn: (signal: AbortSignal) => Promise<T>): Promise<T> {
  if (Date.now() >= deadlineAt) throw new PreparationDeadline();
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let started = false;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => {
        controller.abort();
        reject(
          !started || Date.now() >= deadlineAt
            ? new PreparationDeadline(started)
            : new Error("Resend request timed out"),
        );
      },
      Math.min(CALL_TIMEOUT_MS, deadlineAt - Date.now()),
    );
  });
  try {
    return await Promise.race([
      enqueueResend(() => {
        controller.signal.throwIfAborted();
        if (Date.now() >= deadlineAt) throw new PreparationDeadline();
        started = true;
        return fn(controller.signal);
      }),
      timeout,
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

function requireData<T>(result: { data: T | null; error: { statusCode?: number | null } | null }): T {
  if (result.error || !result.data) throw new ProviderError(result.error?.statusCode);
  return result.data;
}

type Broadcast = typeof emailBroadcasts.$inferSelect;
async function withBroadcast<T>(
  orgId: string,
  broadcastId: string,
  fn: (tx: Tx, row: Broadcast) => Promise<T>,
): Promise<T> {
  return dbAdmin.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(emailBroadcasts)
      .where(and(eq(emailBroadcasts.orgId, orgId), eq(emailBroadcasts.id, broadcastId)))
      .for("update")
      .limit(1);
    if (!row?.preparationStatus || !row.preparationData)
      throw new EmailAdminError("not_found", "Queued broadcast not found");
    return fn(tx, row);
  });
}
async function saveState(
  tx: Tx,
  orgId: string,
  broadcastId: string,
  status: string,
  data: BroadcastPreparationData,
  error: string | null = null,
) {
  await tx
    .update(emailBroadcasts)
    .set({ preparationStatus: status, preparationData: data, preparationError: error })
    .where(and(eq(emailBroadcasts.orgId, orgId), eq(emailBroadcasts.id, broadcastId)));
}
async function markAccepted(orgId: string, broadcastId: string) {
  await withBroadcast(orgId, broadcastId, async (tx, row) => {
    const sentAt = row.sentAt ?? new Date().toISOString();
    await tx
      .update(emailBroadcasts)
      .set({ preparationStatus: "sent", preparationError: null, sentAt })
      .where(and(eq(emailBroadcasts.orgId, orgId), eq(emailBroadcasts.id, broadcastId)));
    await tx
      .update(emailBroadcastRecipients)
      .set({ sentAt })
      .where(and(eq(emailBroadcastRecipients.orgId, orgId), eq(emailBroadcastRecipients.broadcastId, broadcastId)));
  });
}

export interface BroadcastPreparationResult {
  done: boolean;
  progressed: boolean;
  prepared: number;
}

/** Runs one resumable batch. The job runner owns dispatch leases; row locks also fence direct callers. */
export async function processBroadcastPreparation(input: {
  orgId: string;
  broadcastId: string;
  deadlineAt: number;
}): Promise<BroadcastPreparationResult> {
  const { orgId, broadcastId, deadlineAt } = input;
  if (isDemoMode()) {
    await withBroadcast(orgId, broadcastId, async (tx, row) => {
      if (row.preparationStatus !== "sent" && row.preparationStatus !== "failed") {
        await saveState(
          tx,
          orgId,
          broadcastId,
          "failed",
          preparationDataSchema.parse(row.preparationData),
          "External email is disabled in demo mode",
        );
      }
    });
    return { done: true, progressed: true, prepared: 0 };
  }
  if (Date.now() >= deadlineAt) return { done: false, progressed: false, prepared: 0 };
  const existingJob = await dbAdmin.query.emailBroadcasts.findFirst({
    where: and(eq(emailBroadcasts.orgId, orgId), eq(emailBroadcasts.id, broadcastId)),
    columns: { preparationStatus: true },
  });
  if (existingJob?.preparationStatus === "sent") return { done: true, progressed: false, prepared: 0 };
  const context = await marketingContext(orgId);
  const stage = await withBroadcast(orgId, broadcastId, async (tx, row) => {
    if (row.preparationStatus === "sent") return { kind: "done" as const };
    const data = preparationDataSchema.parse(row.preparationData);
    if (row.preparationStatus === "send_pending" || row.preparationStatus === "uncertain") {
      return { kind: "reconcile" as const, data };
    }
    if (row.preparationStatus === "ready") return { kind: "ready" as const, data, progressed: false };
    let prepared = 0;
    let progressed = false;
    try {
      if (!data.segmentId) {
        const segment = requireData(
          await providerCall(deadlineAt, (signal) => context.resend.segments.create({ name: data.name }, { signal })),
        );
        data.segmentId = segment.id;
        progressed = true;
      }
      const segmentId = data.segmentId;
      const rows = await tx
        .select({ id: emailBroadcastRecipients.id, email: emailBroadcastRecipients.email, name: profileTable.name })
        .from(emailBroadcastRecipients)
        .leftJoin(
          profileTable,
          and(eq(profileTable.id, emailBroadcastRecipients.userId), eq(profileTable.orgId, orgId)),
        )
        .where(
          and(
            eq(emailBroadcastRecipients.orgId, orgId),
            eq(emailBroadcastRecipients.broadcastId, broadcastId),
            isNull(emailBroadcastRecipients.preparedAt),
          ),
        )
        .orderBy(asc(emailBroadcastRecipients.id))
        .limit(BATCH_SIZE);
      for (const recipient of rows) {
        if (Date.now() >= deadlineAt) break;
        const existing = await providerCall(deadlineAt, (signal) =>
          context.resend.contacts.get(recipient.email, { signal }),
        );
        if (existing.error && existing.error.statusCode !== 404) requireData(existing);
        if (existing.data) {
          const contactId = existing.data.id;
          const added = await providerCall(deadlineAt, (signal) =>
            context.resend.contacts.segments.add({ contactId, segmentId }, { signal }),
          );
          if (added.error) {
            // A replay after a lost success may already have added this membership. Verify it instead of duplicating it.
            let after: string | undefined;
            let found = false;
            do {
              const page = requireData(
                await providerCall(deadlineAt, (signal) =>
                  context.resend.contacts.segments.list({ contactId, limit: 100, after }, { signal }),
                ),
              );
              found = page.data.some((segment) => segment.id === segmentId);
              after = page.has_more ? page.data.at(-1)?.id : undefined;
            } while (!found && after);
            if (!found) requireData(added);
          }
        } else {
          requireData(
            await providerCall(deadlineAt, (signal) =>
              context.resend.contacts.create(
                {
                  email: recipient.email,
                  firstName: recipient.name?.split(" ")[0] ?? "",
                  segments: [{ id: segmentId }],
                },
                { signal },
              ),
            ),
          );
        }
        await tx
          .update(emailBroadcastRecipients)
          .set({ preparedAt: new Date().toISOString(), error: null })
          .where(
            and(
              eq(emailBroadcastRecipients.orgId, orgId),
              eq(emailBroadcastRecipients.broadcastId, broadcastId),
              eq(emailBroadcastRecipients.id, recipient.id),
            ),
          );
        prepared++;
        progressed = true;
      }
      const remaining = await tx
        .select({ id: emailBroadcastRecipients.id })
        .from(emailBroadcastRecipients)
        .where(
          and(
            eq(emailBroadcastRecipients.orgId, orgId),
            eq(emailBroadcastRecipients.broadcastId, broadcastId),
            isNull(emailBroadcastRecipients.preparedAt),
          ),
        )
        .limit(1);
      if (remaining.length || Date.now() >= deadlineAt) {
        await saveState(tx, orgId, broadcastId, "preparing", data);
        return { kind: "partial" as const, prepared, progressed };
      }
      if (!data.providerBroadcastId) {
        const draft = requireData(
          await providerCall(deadlineAt, (signal) =>
            context.resend.broadcasts.create(
              {
                name: data.name,
                segmentId,
                from: data.from,
                replyTo: data.replyTo,
                subject: row.subject,
                html: data.html,
                text: data.text,
                send: false,
              },
              { signal },
            ),
          ),
        );
        data.providerBroadcastId = draft.id;
      }
      await saveState(tx, orgId, broadcastId, "ready", data);
      return { kind: "ready" as const, data, progressed: true };
    } catch (error) {
      if (error instanceof PreparationDeadline) {
        await saveState(tx, orgId, broadcastId, "preparing", data);
        return { kind: "partial" as const, prepared, progressed };
      }
      // Commit successful recipients before failing the dispatch, so a provider failure does not erase progress.
      const message = error instanceof Error ? error.message : "Broadcast preparation failed";
      await saveState(tx, orgId, broadcastId, "failed", data, message);
      return { kind: "failed" as const, message };
    }
  });
  if (stage.kind === "done") return { done: true, progressed: false, prepared: 0 };
  if (stage.kind === "partial") return { done: false, progressed: stage.progressed, prepared: stage.prepared };
  if (stage.kind === "failed") throw new Error(stage.message);
  if (!stage.data.providerBroadcastId) throw new Error("Broadcast draft identifier is missing");
  const providerId = stage.data.providerBroadcastId;
  if (stage.kind === "reconcile") {
    if (stage.data.sendStartedAt && Date.now() - Date.parse(stage.data.sendStartedAt) < SEND_RECONCILE_DELAY_MS) {
      return { done: false, progressed: false, prepared: 0 };
    }
    const provider = requireData(
      await providerCall(deadlineAt, (signal) => context.resend.broadcasts.get(providerId, { signal })),
    );
    if (["sent", "queued", "scheduled", "sending"].includes(provider.status)) {
      await markAccepted(orgId, broadcastId);
      return { done: true, progressed: true, prepared: 0 };
    }
    throw new Error("Broadcast send remains uncertain; reconcile the existing provider broadcast before retrying");
  }
  if (Date.now() >= deadlineAt) return { done: false, progressed: stage.progressed, prepared: 0 };
  // Commit intent before the only sending call. A retry seeing this marker reconciles; it never sends again.
  const reserved = await withBroadcast(orgId, broadcastId, async (tx, row) => {
    if (row.preparationStatus !== "ready") return false;
    await saveState(tx, orgId, broadcastId, "send_pending", { ...stage.data, sendStartedAt: new Date().toISOString() });
    return true;
  });
  if (!reserved) return { done: false, progressed: false, prepared: 0 };
  try {
    requireData(
      await providerCall(deadlineAt, (signal) => context.resend.broadcasts.send(providerId, undefined, { signal })),
    );
  } catch (error) {
    if (error instanceof PreparationDeadline && !error.requestStarted) {
      await withBroadcast(orgId, broadcastId, async (tx, row) => {
        await saveState(tx, orgId, broadcastId, "ready", preparationDataSchema.parse(row.preparationData));
      });
      return { done: false, progressed: false, prepared: 0 };
    }
    if (
      error instanceof ProviderError &&
      error.statusCode &&
      [400, 401, 403, 404, 405, 410, 413, 415, 422, 429].includes(error.statusCode)
    ) {
      await withBroadcast(orgId, broadcastId, async (tx, row) => {
        await saveState(
          tx,
          orgId,
          broadcastId,
          "failed",
          preparationDataSchema.parse(row.preparationData),
          error.message,
        );
      });
      throw error;
    }
    await withBroadcast(orgId, broadcastId, async (tx, row) => {
      await saveState(
        tx,
        orgId,
        broadcastId,
        "uncertain",
        preparationDataSchema.parse(row.preparationData),
        "Provider acceptance is uncertain; review the existing broadcast",
      );
    });
    throw error;
  }
  await markAccepted(orgId, broadcastId);
  return { done: true, progressed: true, prepared: 0 };
}
