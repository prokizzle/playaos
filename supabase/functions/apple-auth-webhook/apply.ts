import type { AppleEvent, AppleWebhookAction } from "./types.ts";

const REVOKE_TYPES = new Set(["consent-revoked", "account-deleted", "account-delete"]);

/** Whether this event should ban the auth user and mark camp profiles inactive. */
export function shouldRevokeAccess(event: AppleEvent): boolean {
  return REVOKE_TYPES.has(event.type);
}

/**
 * Parse the nested `events` claim from a verified Apple JWT payload.
 * Apple may send `events` as a JSON object or as a JSON-encoded string.
 */
export function parseAppleEvent(events: unknown): AppleEvent {
  const event = (typeof events === "string" ? JSON.parse(events) : events) as Partial<AppleEvent>;
  if (!event || typeof event !== "object") {
    throw new Error("Apple events payload is not an object");
  }
  if (typeof event.type !== "string" || typeof event.sub !== "string") {
    throw new Error("Apple events payload missing type or sub");
  }
  if (typeof event.event_time !== "number") {
    throw new Error("Apple events payload missing event_time");
  }
  return event as AppleEvent;
}

/** Map an event type to the webhook response `action` field. */
export function actionForEvent(event: AppleEvent): AppleWebhookAction {
  switch (event.type) {
    case "consent-revoked":
    case "account-deleted":
    case "account-delete":
      return event.type === "account-delete" ? "account-deleted" : event.type;
    case "email-disabled":
    case "email-enabled":
      return event.type;
    default:
      return "ignored";
  }
}

/**
 * Minimal Supabase admin surface used by the webhook (injected for tests).
 */
export interface AppleWebhookSupabase {
  auth: {
    admin: {
      listUsers: (opts: { page: number; perPage: number }) => Promise<{
        data: {
          users: Array<{
            id: string;
            identities?: Array<{ provider?: string; identity_data?: { sub?: string } }>;
          }>;
        };
        error: { message: string } | null;
      }>;
      updateUserById: (
        id: string,
        attrs: { ban_duration: string },
      ) => Promise<{ error: { message: string } | null }>;
    };
  };
  rpc: (
    name: "revoke_apple_user_sessions",
    args: { p_supabase_user_id: string },
  ) => PromiseLike<{ error: { message: string } | null }>;
  from: (table: string) => {
    update: (values: Record<string, unknown>) => {
      eq: (column: string, value: string) => Promise<{ error: { message: string } | null }>;
    };
  };
}

/**
 * Find a Supabase auth user by Apple `sub` identity claim.
 * Pages through admin.listUsers — Apple does not give us a reverse lookup API.
 */
export async function findUserByAppleSub(
  supabase: AppleWebhookSupabase,
  appleSub: string,
): Promise<{ id: string } | null> {
  // Match apps/platform migration-execute.ts — larger pages cut Edge timeout risk.
  const PAGE_SIZE = 1000;
  let page = 1;

  while (true) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: PAGE_SIZE });
    if (error) throw new Error(error.message);

    const match = data.users.find((u) =>
      u.identities?.some((i) => i.provider === "apple" && i.identity_data?.sub === appleSub),
    );
    if (match) return { id: match.id };

    if (data.users.length < PAGE_SIZE) return null;
    page += 1;
  }
}

/**
 * Ban the auth user, invalidate refresh sessions, deactivate global + camp
 * profiles, and revoke personal public API keys.
 */
export async function revokeAppleLinkedAccess(
  supabase: AppleWebhookSupabase,
  supabaseUserId: string,
): Promise<void> {
  const now = new Date().toISOString();
  const revocations = [
    () => supabase.auth.admin.updateUserById(supabaseUserId, { ban_duration: "876600h" }),
    () => supabase.rpc("revoke_apple_user_sessions", { p_supabase_user_id: supabaseUserId }),
    () =>
      supabase.from("profiles").update({ status: "inactive", updated_at: now }).eq("supabase_user_id", supabaseUserId),
    () => supabase.from("global_accounts").update({ status: "inactive", updated_at: now }).eq("id", supabaseUserId),
    () => supabase.from("public_api_keys").update({ revoked_at: now }).eq("supabase_user_id", supabaseUserId),
  ];
  const failures: Error[] = [];
  for (const revoke of revocations) {
    try {
      const { error } = await revoke();
      if (error) throw new Error(error.message);
    } catch (error) {
      failures.push(error instanceof Error ? error : new Error("Apple access revocation failed", { cause: error }));
    }
  }
  const [firstFailure] = failures;
  if (firstFailure) throw new AggregateError(failures, firstFailure.message);
}
