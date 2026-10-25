import "server-only";
import { listApplications } from "./applications";
import { getApplicationHistory, type ApplicationEvent } from "./application";
import { readAdminCamp, readAdminCampYear } from "./admin-context";
import { getSession } from "./session";
import { listAll } from "./pagination";

export async function requireOperationsAdmin() {
  const ctx = await getSession();
  if (!ctx) throw new Error("Sign in as a camp administrator to continue.");
  return ctx;
}
export async function readAdminSettings() {
  return readAdminCamp(await requireOperationsAdmin());
}
export async function readAdminShifts() {
  const ctx = await requireOperationsAdmin();
  const year = await readAdminCampYear(ctx);
  const shifts = await listAll((cursor) => ctx.client.shifts.adminList({ year, cursor }));
  if (shifts.some((shift) => shift.orgId !== ctx.claims.orgId || shift.year !== year))
    throw new Error("Shift information does not match the configured camp year.");
  return shifts;
}
export type AdminApplicationAuditEvent = ApplicationEvent & { applicantName: string; timestampMs: number };
export async function readAdminApplicationAudit() {
  const ctx = await requireOperationsAdmin();
  const applications = await listApplications(ctx);
  const events: AdminApplicationAuditEvent[] = [];
  for (let offset = 0; offset < applications.length; offset += 10) {
    const batch = await Promise.all(
      applications.slice(offset, offset + 10).map(async (application) => {
        const history = await getApplicationHistory(ctx, application.id);
        return history.map((item) => ({
          ...item,
          applicantName: application.member.name || "Unknown",
          timestampMs: Date.parse(item.timestamp),
        }));
      }),
    );
    events.push(...batch.flat());
  }
  return events.sort((a, b) => b.timestampMs - a.timestampMs);
}
