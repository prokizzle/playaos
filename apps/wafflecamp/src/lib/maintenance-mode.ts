import { ConflictError } from "@/lib/errors/errors";

/**
 * Site-wide maintenance gate for migration windows. Default off.
 *
 * Flip `MAINTENANCE_MODE=true` (server env) and redeploy to serve the
 * `/maintenance` page for every page route. API routes under `/api/*` keep
 * running so cron jobs and provider webhooks are not interrupted, and the
 * maintenance page itself is exempt so it can render.
 */
export function isMaintenanceMode(): boolean {
  return process.env.MAINTENANCE_MODE === "true";
}

const MAINTENANCE_EXEMPT_PREFIXES = ["/api/", "/_next/", "/maintenance"];

/** True when a request for `pathname` should be shown the maintenance page. */
export function shouldServeMaintenance(pathname: string): boolean {
  if (!isMaintenanceMode()) return false;
  return !MAINTENANCE_EXEMPT_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

export function isScholarshipsInMaintenanceMode(): boolean {
  return process.env.SCHOLARSHIPS_MAINTENANCE_MODE === "true";
}

export function requireScholarshipsNotInMaintenanceMode(): void {
  if (isScholarshipsInMaintenanceMode()) {
    throw new ConflictError(
      "Scholarships are temporarily in maintenance mode for migration. Try again in a few minutes.",
    );
  }
}

export const requireNotInMaintenanceMode = requireScholarshipsNotInMaintenanceMode;
