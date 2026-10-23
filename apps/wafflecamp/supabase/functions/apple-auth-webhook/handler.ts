export interface AppleEvent {
  type: string;
  sub: string;
  event_time: number;
}
export interface AppleWebhookClient {
  auth: {
    admin: {
      updateUserById(id: string, input: { ban_duration: string }): Promise<{ error: { message: string } | null }>;
    };
  };
  rpc(name: string, input: { p_supabase_user_id: string }): PromiseLike<{ error: { message: string } | null }>;
  from(table: string): {
    update(input: { status: string; updated_at: string }): {
      eq(column: string, id: string): PromiseLike<{ error: { message: string } | null }>;
    };
  };
}
export interface AppleWebhookOptions {
  supabaseUrl?: string;
  supabaseServiceKey?: string;
  appleClientId?: string;
  createClient(url: string, key: string): AppleWebhookClient;
  verifyAppleJwt(token: string, audience: string): Promise<{ events: string | AppleEvent }>;
  findUserByAppleSub(client: AppleWebhookClient, sub: string): Promise<{ id: string } | null>;
}

/** Distinguish a temporary Apple key-service failure from an invalid signature. */
export class AppleWebhookUnavailableError extends Error {}
class AppleWebhookClientError extends Error {}

function json(body: object, status = 200): Response {
  return Response.json(body, { status });
}

async function readPayload(req: Request): Promise<string> {
  const contentType = req.headers.get("content-type")?.toLowerCase() ?? "";
  const payload =
    contentType.includes("application/x-www-form-urlencoded") || contentType.includes("multipart/form-data")
      ? (await req.formData()).get("payload")
      : ((await req.json()) as { payload?: unknown } | null)?.payload;
  if (typeof payload !== "string" || !payload.trim()) throw new Error("Missing payload");
  return payload;
}

function parseEvent(value: string | AppleEvent): AppleEvent {
  const event = (typeof value === "string" ? JSON.parse(value) : value) as Partial<AppleEvent> | null;
  if (
    !event ||
    typeof event.type !== "string" ||
    typeof event.sub !== "string" ||
    !event.sub ||
    typeof event.event_time !== "number" ||
    !Number.isFinite(event.event_time)
  ) {
    throw new Error("Invalid Apple event");
  }
  return event as AppleEvent;
}

async function revokeAccess(client: AppleWebhookClient, userId: string): Promise<void> {
  const operations = [
    () => client.auth.admin.updateUserById(userId, { ban_duration: "876600h" }),
    () => client.rpc("revoke_apple_user_sessions", { p_supabase_user_id: userId }),
    () => client.from("profiles").update({ status: "inactive", updated_at: new Date().toISOString() }).eq("id", userId),
  ];
  const failures: unknown[] = [];
  for (const operation of operations) {
    try {
      const { error } = await operation();
      if (error) throw new Error(error.message);
    } catch (error) {
      failures.push(error);
    }
  }
  if (failures.length) throw new AggregateError(failures, "Apple access revocation failed");
}

export function createAppleWebhook(options: AppleWebhookOptions) {
  return async (req: Request): Promise<Response> => {
    if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
    try {
      let token: string;
      try {
        token = await readPayload(req);
      } catch {
        throw new AppleWebhookClientError("Invalid notification body");
      }
      const { supabaseUrl, supabaseServiceKey, appleClientId } = options;
      if (!supabaseUrl || !supabaseServiceKey || !appleClientId) throw new Error("Missing webhook configuration");
      let event: AppleEvent;
      try {
        const verified = await options.verifyAppleJwt(token, appleClientId);
        event = parseEvent(verified.events);
      } catch (error) {
        if (error instanceof AppleWebhookUnavailableError) throw error;
        throw new AppleWebhookClientError("Invalid signed notification");
      }
      const revoke = ["consent-revoked", "account-delete", "account-deleted"].includes(event.type);
      if (!revoke && !["email-disabled", "email-enabled"].includes(event.type))
        return json({ received: true, action: "ignored" });
      const client = options.createClient(supabaseUrl, supabaseServiceKey);
      const user = await options.findUserByAppleSub(client, event.sub);
      if (!user) return json({ received: true, action: "no_user_found" });
      if (revoke) await revokeAccess(client, user.id);
      return json({ received: true, action: event.type });
    } catch (error) {
      // Never log the signed payload, Apple subject, or member identity.
      console.error(
        "[apple-auth-webhook]",
        error instanceof AppleWebhookClientError ? "invalid notification" : "processing failed",
      );
      return json({ error: "Webhook processing failed" }, error instanceof AppleWebhookClientError ? 400 : 500);
    }
  };
}
