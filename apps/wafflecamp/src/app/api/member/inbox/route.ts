import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import { logError } from "@/lib/errors/logger";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { inboxMessageSchema } from "@/lib/playaos/domains/member-inbox";
import { globalBackend } from "@/lib/playaos/flag";

const pagination = z.object({
  limit: z.coerce.number().int().min(1).max(100),
  offset: z.coerce
    .number()
    .int()
    .min(0)
    .max(Number.MAX_SAFE_INTEGER - 100),
});
const readBody = z
  .object({
    notificationIds: z.array(z.string().uuid()).min(1).max(100),
    expectedProfileId: z.string().uuid(),
    expectedBackend: z.enum(["legacy", "playaos"]),
  })
  .strict();
const legacyRows = z.array(
  z.object({
    id: z.string().uuid(),
    category: z.string(),
    title: z.string(),
    body: z.string(),
    data: z.record(z.string(), z.unknown()).nullable(),
    sent_at: z.string().nullable(),
    created_at: z.string(),
    read_at: z.string().nullable(),
  }),
);

export async function GET(request: NextRequest) {
  const canonical = globalBackend() === "playaos";
  const auth = canonical ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (auth instanceof Response) return auth;
  const legacy = auth ? null : await getAuthenticatedUser(request);
  if (!auth && (!legacy?.user || legacy.error)) return apiError(legacy?.error ?? "Unauthorized", 401);
  const params = new URL(request.url).searchParams;
  const query = pagination.safeParse({ limit: params.get("limit") ?? "100", offset: params.get("offset") ?? "0" });
  if (!query.success) return apiError("Invalid inbox pagination", 400);
  try {
    if (auth)
      return apiSuccess({
        ...(await auth.domains.inbox.list(query.data.limit, query.data.offset)),
        receiptContext: { profileId: auth.member.id, backend: "playaos", writeVersion: 1 },
      });
    if (!legacy?.supabase || !legacy.user) return apiError("Unauthorized", 401);
    const [rows, count] = await Promise.all([
      legacy.supabase.rpc("get_user_notifications", { uid: legacy.user.id }),
      legacy.supabase.rpc("unread_notification_count", { uid: legacy.user.id }),
    ]);
    if (rows.error) throw rows.error;
    if (count.error) throw count.error;
    const messages = legacyRows.parse(rows.data ?? []).map((row) =>
      inboxMessageSchema.parse({
        id: row.id,
        category: row.category,
        title: row.title,
        body: row.body,
        data: typeof row.data?.link === "string" ? { link: row.data.link } : null,
        sentAt: row.sent_at,
        createdAt: row.created_at,
        readAt: row.read_at,
      }),
    );
    return apiSuccess({
      notifications: messages.slice(query.data.offset, query.data.offset + query.data.limit),
      total: messages.length,
      unreadCount: count.data ?? 0,
      receiptContext: { profileId: legacy.user.id, backend: "legacy", writeVersion: 1 },
    });
  } catch (error) {
    if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
    logError(error, { action: "member/inbox" });
    return apiError("Failed to fetch inbox", 500);
  }
}

export async function PUT(request: NextRequest) {
  const auth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false, false, "account") : null;
  if (auth instanceof Response) return auth;
  const legacy = auth ? null : await getAuthenticatedUser(request);
  if (!auth && (!legacy?.user || legacy.error)) return apiError(legacy?.error ?? "Unauthorized", 401);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("Invalid JSON", 400);
  }
  const parsed = readBody.safeParse(body);
  if (!parsed.success) return apiError("Invalid inbox acknowledgement", 400);
  const profileId = auth?.member.id ?? legacy?.user?.id;
  if (
    parsed.data.expectedProfileId.toLowerCase() !== profileId?.toLowerCase() ||
    parsed.data.expectedBackend !== (auth ? "playaos" : "legacy")
  )
    return apiError("Inbox target changed; refresh before acknowledging messages", 409);
  const ids = [...new Set(parsed.data.notificationIds.map((id) => id.toLowerCase()))];
  try {
    if (auth) await auth.domains.inbox.markRead(ids);
    else {
      if (!legacy?.supabase || !legacy.user) return apiError("Unauthorized", 401);
      const { data, error } = await legacy.supabase.rpc("get_user_notifications", { uid: legacy.user.id });
      if (error) throw error;
      const visible = new Set(legacyRows.parse(data ?? []).map((row) => row.id.toLowerCase()));
      if (ids.some((id) => !visible.has(id))) return apiError("Inbox notification not found", 404);
      const write = await legacy.supabase.from("notification_reads").upsert(
        ids.map((id) => ({ notification_id: id, user_id: legacy.user.id })),
        { onConflict: "notification_id,user_id", ignoreDuplicates: true },
      );
      if (write.error) throw write.error;
    }
    return apiSuccess({ success: true });
  } catch (error) {
    if (error instanceof ApiClientError) return apiError(error.message, error.status, error);
    logError(error, { action: "member/inbox.read" });
    return apiError("Failed to acknowledge inbox", 500);
  }
}
