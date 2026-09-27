import { dbAdmin } from "@playa-os/db/client";
import { emailRetries } from "@playa-os/db/schema";
import { and, count, desc, eq, gte, ilike, inArray, lte, type SQL, sql } from "drizzle-orm";

type EmailRetryStatus = (typeof emailRetries.status.enumValues)[number];

/** Every `email_retries.status` value (for validating API filters). */
export const EMAIL_RETRY_STATUSES = emailRetries.status.enumValues;

export interface EmailRetryFilters {
  orgId: string;
  /** Restrict to specific retry statuses. */
  statuses?: EmailRetryStatus[];
  /** Case-insensitive recipient-address search. */
  recipient?: string;
  /** Inclusive lower bound on `updated_at` (ISO string). */
  fromIso?: string;
  /** Inclusive upper bound on `updated_at` (ISO string). */
  toIso?: string;
  limit?: number;
  offset?: number;
}

const RETRY_COLUMNS = {
  id: emailRetries.id,
  emailLogId: emailRetries.emailLogId,
  recipientAddress: emailRetries.recipientAddress,
  status: emailRetries.status,
  retryCount: emailRetries.retryCount,
  nextRetryAt: emailRetries.nextRetryAt,
  lastSmtpCode: emailRetries.lastSmtpCode,
  lastSmtpMessage: emailRetries.lastSmtpMessage,
  failureClass: emailRetries.failureClass,
  emailType: emailRetries.emailType,
  createdAt: emailRetries.createdAt,
  updatedAt: emailRetries.updatedAt,
};

function conditions(filters: EmailRetryFilters): SQL[] {
  const conds: SQL[] = [eq(emailRetries.orgId, filters.orgId)];
  // An explicit empty list means "match no statuses" (not "no filter").
  if (filters.statuses !== undefined) {
    conds.push(filters.statuses.length > 0 ? inArray(emailRetries.status, filters.statuses) : sql`false`);
  }
  if (filters.recipient) conds.push(ilike(emailRetries.recipientAddress, `%${filters.recipient}%`));
  if (filters.fromIso) conds.push(gte(emailRetries.updatedAt, filters.fromIso));
  if (filters.toIso) conds.push(lte(emailRetries.updatedAt, filters.toIso));
  return conds;
}

/** Org-scoped email retry rows, most recently updated first. Content columns are omitted. */
export async function listEmailRetries(filters: EmailRetryFilters) {
  return dbAdmin
    .select(RETRY_COLUMNS)
    .from(emailRetries)
    .where(and(...conditions(filters)))
    .orderBy(desc(emailRetries.updatedAt))
    .limit(filters.limit ?? 50)
    .offset(filters.offset ?? 0);
}

/** Per-status row counts for the same filters (matches the delivery dashboard tabs). */
export async function countEmailRetriesByStatus(filters: Omit<EmailRetryFilters, "limit" | "offset" | "statuses">) {
  const rows = await dbAdmin
    .select({ status: emailRetries.status, total: count() })
    .from(emailRetries)
    .where(and(...conditions(filters)))
    .groupBy(emailRetries.status);
  return rows.map((row) => ({ status: row.status, total: Number(row.total) }));
}
