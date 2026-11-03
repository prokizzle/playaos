/**
 * Expo push consumer (PLA-1182).
 *
 * Replaces the PLA-532 OneSignal ack-drain stub: loads active `device_tokens` for
 * the message's org + recipients, posts to Expo's push API, logs outcomes, and
 * deactivates tokens Expo reports as `DeviceNotRegistered`.
 *
 * Device registration already lives at portal `POST /api/member/devices` — this
 * consumer only sends. Web cutover does not require mobile to call the worker.
 *
 * Uses PostgREST fetch (same pattern as givebutter-refund) so unit tests do not
 * need Deno's `https://esm.sh` imports.
 */

import { readEventId, withEventId } from "./event-scope.ts";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
const EXPO_BATCH_SIZE = 100;
const REST_IN_CHUNK = 100;
const REST_PAGE_SIZE = 1000;
/** Continuations via pgmq_send reset read_ct — bound them with payload.retryCount. */
const MAX_PUSH_CONTINUATIONS = 3;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Queue category → profiles.push_notification_prefs topic key. */
const CATEGORY_TO_TOPIC: Record<string, string> = {
  shift_reminder: "shift_reminders",
  shift_assignment_notification: "shift_reminders",
  payment_confirmation: "payment_reminders",
  payment_reminder: "payment_reminders",
  payment_nudge: "payment_reminders",
  document_reminder: "document_requests",
  admin_broadcast: "camp_announcements",
  member_logistics_notification: "camp_announcements",
  application_received: "event_updates",
  application_approved: "event_updates",
  application_rejected: "event_updates",
  application_waitlisted: "event_updates",
  interview_invite: "event_updates",
  interview_confirmation: "event_updates",
  interview_cancellation: "event_updates",
  interviewer_assigned: "event_updates",
  interview_notification: "event_updates",
  interview_cancellation_notification: "event_updates",
  new_applicant_notification: "event_updates",
  onboarding_reminder: "event_updates",
};

export interface PushMessage {
  orgId: string;
  title: string;
  body: string;
  category: string;
  userIds?: string[];
  role?: string;
  data?: Record<string, string>;
  /** Canonical event the push belongs to; also copied into `data` for deep links. */
  eventId?: string;
  retryCount?: number;
}

export interface ExpoPushTicket {
  status: "ok" | "error";
  id?: string;
  message?: string;
  details?: { error?: string; expoPushToken?: string };
}

export interface DeviceRow {
  id: string;
  user_id: string;
  token: string;
  platform: string;
}

interface ProfileRow {
  id: string;
  push_notification_prefs: Record<string, boolean> | null;
}

export function parsePushMessage(message: Record<string, unknown>): PushMessage {
  const orgId = typeof message.orgId === "string" ? message.orgId : "";
  if (!UUID_RE.test(orgId)) throw new Error("Invalid orgId");
  const title = typeof message.title === "string" ? message.title : "";
  const body = typeof message.body === "string" ? message.body : "";
  const category = typeof message.category === "string" ? message.category : "";
  if (!title || !body || !category) throw new Error("Push message requires title, body, and category");

  const rawUserIds = Array.isArray(message.userIds) ? message.userIds : undefined;
  const userIds = rawUserIds
    ? rawUserIds.filter((id): id is string => typeof id === "string" && UUID_RE.test(id))
    : undefined;
  if (rawUserIds && rawUserIds.length > 0 && (!userIds || userIds.length === 0)) {
    throw new Error("Push message userIds contained no valid UUIDs");
  }
  const role = typeof message.role === "string" ? message.role : undefined;
  const rawData =
    message.data && typeof message.data === "object" && !Array.isArray(message.data)
      ? (message.data as Record<string, string>)
      : undefined;
  const retryCount = typeof message.retryCount === "number" ? message.retryCount : undefined;

  if ((!userIds || userIds.length === 0) && !role) {
    throw new Error("Push message requires userIds and/or role");
  }

  // Legacy messages without eventId stay org-wide. An event-scoped push must name its
  // recipients: roles are org-wide, so a role cannot be narrowed to one event here.
  const eventId = readEventId(message);
  if (eventId && (role || !userIds || userIds.length === 0)) {
    throw new Error("Event-scoped push requires userIds and no role; role targeting is org-wide");
  }
  const data = eventId ? withEventId(eventId, rawData) : rawData;

  return { orgId, title, body, category, userIds, role, data, eventId, retryCount };
}

export function chunkTokens<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

export function isExpoPushToken(token: string): boolean {
  return token.startsWith("ExponentPushToken[") || token.startsWith("ExpoPushToken[");
}

export function prefsAllowCategory(
  prefs: Record<string, boolean> | null | undefined,
  category: string,
): boolean {
  const topic = CATEGORY_TO_TOPIC[category];
  if (!topic) return true;
  if (!prefs || typeof prefs !== "object") return true;
  return prefs[topic] !== false;
}

/** Build Expo push messages for one batch of device rows. */
export function buildExpoMessages(
  devices: DeviceRow[],
  msg: Pick<PushMessage, "title" | "body" | "data" | "category">,
): Array<Record<string, unknown>> {
  return devices.filter((d) => isExpoPushToken(d.token)).map((d) => ({
    to: d.token,
    title: msg.title,
    body: msg.body,
    data: { ...(msg.data ?? {}), category: msg.category },
    sound: "default",
  }));
}

export function tokensToDeactivate(devices: DeviceRow[], tickets: ExpoPushTicket[]): string[] {
  const dead: string[] = [];
  for (let i = 0; i < tickets.length; i++) {
    const ticket = tickets[i];
    const device = devices[i];
    if (!ticket || !device) continue;
    if (ticket.status === "error" && ticket.details?.error === "DeviceNotRegistered") {
      dead.push(device.id);
    }
  }
  return dead;
}

function restHeaders(serviceKey: string): HeadersInit {
  return {
    "Content-Type": "application/json",
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    Prefer: "return=minimal",
  };
}

async function fetchProfilesPage(
  supabaseUrl: string,
  serviceKey: string,
  params: URLSearchParams,
  offset: number,
  fetchImpl: typeof fetch,
): Promise<ProfileRow[]> {
  const res = await fetchImpl(`${supabaseUrl}/rest/v1/profiles?${params}`, {
    headers: {
      ...restHeaders(serviceKey),
      Prefer: "return=representation",
      Range: `${offset}-${offset + REST_PAGE_SIZE - 1}`,
    },
  });
  // Exact multiples of max_rows yield a Range past the end → 416 with an empty body.
  if (res.status === 416) return [];
  if (!res.ok) throw new Error(`Failed to resolve push recipients: ${res.status}`);
  return (await res.json()) as ProfileRow[];
}

/** Always org-scopes IDs and returns prefs for topic filtering. */
export async function resolveRecipients(
  msg: PushMessage,
  supabaseUrl: string,
  serviceKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ProfileRow[]> {
  const byId = new Map<string, ProfileRow>();

  if (msg.role) {
    const params = new URLSearchParams();
    params.set("select", "id,push_notification_prefs");
    params.set("org_id", `eq.${msg.orgId}`);
    params.set("role", `eq.${msg.role}`);
    params.set("status", "in.(approved,active)");
    params.set("order", "id.asc");
    let offset = 0;
    for (;;) {
      const page = await fetchProfilesPage(supabaseUrl, serviceKey, params, offset, fetchImpl);
      for (const row of page) byId.set(row.id, row);
      if (page.length === 0 || page.length < REST_PAGE_SIZE) break;
      offset += REST_PAGE_SIZE;
    }
  }

  if (msg.userIds && msg.userIds.length > 0) {
    const before = byId.size;
    for (const chunk of chunkTokens([...new Set(msg.userIds)], REST_IN_CHUNK)) {
      const params = new URLSearchParams();
      params.set("select", "id,push_notification_prefs");
      params.set("org_id", `eq.${msg.orgId}`);
      params.set("id", `in.(${chunk.join(",")})`);
      const page = await fetchProfilesPage(supabaseUrl, serviceKey, params, 0, fetchImpl);
      for (const row of page) byId.set(row.id, row);
    }
    // userIds were the only targeting path and none belonged to this org.
    if (!msg.role && byId.size === before) {
      throw new Error(`No profiles in org ${msg.orgId} match the provided userIds`);
    }
  }

  return [...byId.values()];
}

export async function loadActiveDevices(
  orgId: string,
  userIds: string[],
  supabaseUrl: string,
  serviceKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<DeviceRow[]> {
  if (userIds.length === 0) return [];
  const devices: DeviceRow[] = [];
  for (const chunk of chunkTokens(userIds, REST_IN_CHUNK)) {
    const params = new URLSearchParams();
    params.set("select", "id,user_id,token,platform");
    params.set("org_id", `eq.${orgId}`);
    params.set("is_active", "eq.true");
    params.set("user_id", `in.(${chunk.join(",")})`);
    params.set("order", "id.asc");

    let offset = 0;
    for (;;) {
      const res = await fetchImpl(`${supabaseUrl}/rest/v1/device_tokens?${params}`, {
        headers: {
          ...restHeaders(serviceKey),
          Prefer: "return=representation",
          Range: `${offset}-${offset + REST_PAGE_SIZE - 1}`,
        },
      });
      if (res.status === 416) break;
      if (!res.ok) throw new Error(`Failed to load device tokens: ${res.status}`);
      const page = (await res.json()) as DeviceRow[];
      devices.push(...page);
      if (page.length === 0 || page.length < REST_PAGE_SIZE) break;
      offset += REST_PAGE_SIZE;
    }
  }
  return devices;
}

export async function sendExpoPushBatch(
  messages: Array<Record<string, unknown>>,
  fetchImpl: typeof fetch = fetch,
): Promise<ExpoPushTicket[]> {
  if (messages.length === 0) return [];
  const res = await fetchImpl(EXPO_PUSH_URL, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Accept-Encoding": "gzip, deflate",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(messages),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Expo push failed: ${res.status} ${text.slice(0, 200)}`);
  }
  const json = (await res.json()) as { data?: ExpoPushTicket[] };
  const tickets = json.data;
  if (!Array.isArray(tickets) || tickets.length !== messages.length) {
    throw new Error(
      `Expo push returned ${Array.isArray(tickets) ? tickets.length : "invalid"} tickets for ${messages.length} messages`,
    );
  }
  return tickets;
}

async function requeueRemainingRecipients(
  msg: PushMessage,
  remainingUserIds: string[],
  supabaseUrl: string,
  serviceKey: string,
  fetchImpl: typeof fetch,
): Promise<"requeued" | "exhausted"> {
  if (remainingUserIds.length === 0) return "requeued";
  const nextRetry = (msg.retryCount ?? 0) + 1;
  if (nextRetry > MAX_PUSH_CONTINUATIONS) {
    console.error(
      JSON.stringify({
        event: "push_continuation_exhausted",
        orgId: msg.orgId,
        remaining: remainingUserIds.length,
        retryCount: msg.retryCount ?? 0,
      }),
    );
    return "exhausted";
  }
  const res = await fetchImpl(`${supabaseUrl}/rest/v1/rpc/pgmq_send`, {
    method: "POST",
    headers: restHeaders(serviceKey),
    body: JSON.stringify({
      queue_name: "playaos_push_queue",
      message: {
        type: "push",
        orgId: msg.orgId,
        title: msg.title,
        body: msg.body,
        category: msg.category,
        data: msg.data,
        ...(msg.eventId ? { eventId: msg.eventId } : {}),
        userIds: remainingUserIds,
        retryCount: nextRetry,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`push: failed to requeue remaining recipients: ${res.status}`);
  }
  return "requeued";
}

export async function deactivateTokens(
  orgId: string,
  deviceIds: string[],
  supabaseUrl: string,
  serviceKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (deviceIds.length === 0) return;
  for (const chunk of chunkTokens(deviceIds, REST_IN_CHUNK)) {
    const params = new URLSearchParams();
    params.set("org_id", `eq.${orgId}`);
    params.set("id", `in.(${chunk.join(",")})`);
    const res = await fetchImpl(`${supabaseUrl}/rest/v1/device_tokens?${params}`, {
      method: "PATCH",
      headers: restHeaders(serviceKey),
      body: JSON.stringify({ is_active: false, updated_at: new Date().toISOString() }),
    });
    if (!res.ok) {
      throw new Error(`push: failed to deactivate dead tokens: ${res.status}`);
    }
  }
}

export async function insertNotificationLog(
  row: Record<string, unknown>,
  supabaseUrl: string,
  serviceKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const res = await fetchImpl(`${supabaseUrl}/rest/v1/notification_log`, {
    method: "POST",
    headers: restHeaders(serviceKey),
    body: JSON.stringify(row),
  });
  if (!res.ok) {
    throw new Error(`push: notification_log insert failed: ${res.status}`);
  }
}

export async function processPushMessage(
  message: Record<string, unknown>,
  opts: { fetchImpl?: typeof fetch } = {},
): Promise<void> {
  const msg = parsePushMessage(message);
  const fetchImpl = opts.fetchImpl ?? fetch;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) {
    throw new Error("Missing required env vars: SUPABASE_URL and/or SUPABASE_SERVICE_ROLE_KEY");
  }

  const profiles = await resolveRecipients(msg, supabaseUrl, serviceKey, fetchImpl);
  const allowed = profiles.filter((p) => prefsAllowCategory(p.push_notification_prefs, msg.category));
  const recipientIds = allowed.map((p) => p.id);

  if (recipientIds.length === 0) {
    console.log(`push: all recipients opted out or none resolved for org ${msg.orgId}`);
    await insertNotificationLog(
      {
        user_ids: [],
        category: msg.category,
        title: msg.title,
        body: msg.body,
        data: msg.data ?? {},
        status: "failed",
        sent_at: new Date().toISOString(),
        org_id: msg.orgId,
        error: "no_eligible_recipients",
      },
      supabaseUrl,
      serviceKey,
      fetchImpl,
    );
    return;
  }

  const devices = await loadActiveDevices(msg.orgId, recipientIds, supabaseUrl, serviceKey, fetchImpl);
  const expoDevices = devices.filter((d) => isExpoPushToken(d.token));

  if (expoDevices.length === 0) {
    console.log(`push: no Expo tokens for org ${msg.orgId} (${recipientIds.length} recipients)`);
    await insertNotificationLog(
      {
        user_ids: recipientIds,
        category: msg.category,
        title: msg.title,
        body: msg.body,
        data: msg.data ?? {},
        status: "failed",
        sent_at: new Date().toISOString(),
        org_id: msg.orgId,
        error: "no_expo_devices",
      },
      supabaseUrl,
      serviceKey,
      fetchImpl,
    );
    return;
  }

  const deadDeviceIds: string[] = [];
  const deliveredUserIds = new Set<string>();
  let sent = 0;
  let failed = 0;
  let rateLimitedWithPartial = false;
  let cleanupError: string | null = null;
  let requeueError: string | null = null;
  const batches = chunkTokens(expoDevices, EXPO_BATCH_SIZE);
  let nextBatchIndex = 0;

  const safeRequeue = async (userIds: string[]) => {
    try {
      const outcome = await requeueRemainingRecipients(msg, userIds, supabaseUrl, serviceKey, fetchImpl);
      if (outcome === "exhausted") {
        requeueError = `continuation_exhausted after ${msg.retryCount ?? 0} retries`;
      }
    } catch (err) {
      // Remainder must stay retryable — do not ack the parent after a failed requeue.
      throw err instanceof Error ? err : new Error("requeue_failed");
    }
  };

  for (; nextBatchIndex < batches.length; nextBatchIndex++) {
    const batch = batches[nextBatchIndex]!;
    const payloads = buildExpoMessages(batch, msg);
    let tickets: ExpoPushTicket[];
    try {
      tickets = await sendExpoPushBatch(payloads, fetchImpl);
    } catch (err) {
      if (sent === 0) throw err;
      const remaining = batches.slice(nextBatchIndex).flatMap((b) => b.map((d) => d.user_id));
      await safeRequeue([...new Set(remaining)]);
      failed += remaining.length;
      break;
    }
    deadDeviceIds.push(...tokensToDeactivate(batch, tickets));

    let rateLimited = false;
    for (let i = 0; i < tickets.length; i++) {
      const t = tickets[i]!;
      if (t.status === "ok") {
        sent += 1;
        deliveredUserIds.add(batch[i]!.user_id);
      } else if (t.details?.error === "MessageRateExceeded") {
        rateLimited = true;
        failed += 1;
      } else {
        failed += 1;
      }
    }

    if (rateLimited) {
      if (sent === 0) {
        throw new Error("Expo retryable error: MessageRateExceeded");
      }
      rateLimitedWithPartial = true;
      const remaining = batches.slice(nextBatchIndex + 1).flatMap((b) => b.map((d) => d.user_id));
      const rateLimitedUsers = batch
        .filter((_, i) => tickets[i]?.details?.error === "MessageRateExceeded")
        .map((d) => d.user_id);
      await safeRequeue([...new Set([...remaining, ...rateLimitedUsers])]);
      break;
    }
  }

  try {
    await deactivateTokens(msg.orgId, deadDeviceIds, supabaseUrl, serviceKey, fetchImpl);
  } catch (err) {
    cleanupError = err instanceof Error ? err.message : "deactivate_failed";
    if (sent === 0) throw err;
    console.error("push: token cleanup failed after partial delivery:", cleanupError);
  }

  const loggedUserIds = deliveredUserIds.size > 0 ? [...deliveredUserIds] : recipientIds;
  const logStatus =
    sent === 0 ? "failed" : rateLimitedWithPartial || requeueError ? "sent" : failed > 0 && sent === 0 ? "failed" : "sent";

  try {
    await insertNotificationLog(
      {
        user_ids: loggedUserIds,
        category: msg.category,
        title: msg.title,
        body: msg.body,
        data: msg.data ?? {},
        status: logStatus,
        sent_at: new Date().toISOString(),
        org_id: msg.orgId,
        error:
          [
            failed > 0
              ? `${failed} Expo ticket(s) failed${rateLimitedWithPartial ? " (partial rate-limit; remaining requeued)" : ""}`
              : null,
            cleanupError,
            requeueError ? `requeue_failed: ${requeueError}` : null,
          ]
            .filter(Boolean)
            .join("; ") || null,
      },
      supabaseUrl,
      serviceKey,
      fetchImpl,
    );
  } catch (err) {
    // Delivery already happened — do not rethrow or pgmq will duplicate sends.
    console.error("push: notification_log insert failed after delivery:", err);
  }

  console.log(`push: org=${msg.orgId} sent=${sent} failed=${failed} deactivated=${deadDeviceIds.length}`);
}
