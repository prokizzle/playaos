import type { SupabaseClient } from "@supabase/supabase-js";

import type { sendEmail } from "@/lib/email/client";
import type { GivebutterClient } from "@/lib/givebutter/client";
import type { sendPush } from "@/lib/notifications/push";
import type { Database } from "@/types/database";

interface ProcessorLogContext {
  action?: string;
  userId?: string;
  extra?: Record<string, unknown>;
}

export interface ProcessorDeps {
  /** Service-role Supabase client with RLS bypass for webhook processing. */
  admin: SupabaseClient<Database>;
  client: GivebutterClient;
  sendEmail: typeof sendEmail;
  sendPush: typeof sendPush;
  logInfo: (msg: string, ctx?: ProcessorLogContext) => void;
  logError: (err: unknown, ctx?: ProcessorLogContext) => void;
  logWarning: (msg: string, ctx?: ProcessorLogContext) => void;
}

export interface ProcessorResult {
  success: boolean;
  userId?: string;
  refund?: boolean;
  skipped?: boolean;
  category?: string;
  /** The payer has no profile — money recorded, member side effects skipped. */
  unmatched?: boolean;
}
