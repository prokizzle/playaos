import { DrizzleQueryError } from "drizzle-orm/errors";

/**
 * The error shape a pooler checkout timeout actually reaches callers as,
 * reproduced against the shipping versions (postgres@3.4.9 + drizzle-orm@0.45.2).
 *
 * Supavisor answers an over-subscribed transaction-mode connection with a
 * Postgres `ErrorResponse` carrying `C ECHECKOUTTIMEOUT` / `M (ECHECKOUTTIMEOUT)
 * unable to check out connection from the pool after 15000ms in Transaction
 * mode`. postgres.js raises that as a `PostgresError` (it adds `severity` /
 * `severity_local`; neither affects matching), and Drizzle wraps it:
 *
 *   DrizzleQueryError { message: "Failed query: <sql>\nparams: …", cause: PostgresError }
 *
 * So `code` and the timeout message live on `cause` ONLY — an `isPoolCheckoutTimeout`
 * that inspects just the outer error matches nothing and retries nothing
 * (PLAYA-OS-15: the /mcp mitigation shipped in #1992 was a silent no-op because
 * its tests used a bare error that production never produces).
 */
export function drizzleWrappedPoolCheckoutTimeout(
  sqlText = 'select "id" from "listings" where "listings"."status" = $1',
): DrizzleQueryError {
  const driverError = Object.assign(
    new Error("(ECHECKOUTTIMEOUT) unable to check out connection from the pool after 15000ms in Transaction mode"),
    { name: "PostgresError", code: "ECHECKOUTTIMEOUT" },
  );
  return new DrizzleQueryError(sqlText, [], driverError);
}
