import "server-only";
import * as Sentry from "@sentry/nextjs";
import { getSession } from "./session";
import { readAdminCampYear } from "./admin-context";
import { listAll } from "./pagination";

export async function readAdminDashboard() {
  const ctx = await getSession();
  if (!ctx) throw new Error("Sign in as a camp administrator to continue.");
  const year = await readAdminCampYear(ctx);
  const [applications, members, shifts] = await Promise.allSettled([
    listAll((cursor) => ctx.client.admin.applications.list({ year, cursor })).then((rows) => {
      if (rows.some((row) => row.orgId !== ctx.claims.orgId || row.year !== year))
        throw new Error("Application scope mismatch");
      return {
        pending: rows.filter((row) => row.status === "pending").length,
        inviteSent: rows.filter((row) => row.status === "invite_sent").length,
        interviewed: rows.filter((row) => row.status === "interviewed").length,
        approved: rows.filter((row) => row.status === "approved").length,
        waitlisted: rows.filter((row) => row.status === "waitlisted").length,
        rejected: rows.filter((row) => row.status === "rejected").length,
        total: rows.length,
      };
    }),
    ctx.client.members.list({ roles: "member,admin,super_admin", limit: 1 }).then((page) => {
      if (!Number.isInteger(page.total) || page.total < 0 || page.data.some((row) => row.orgId !== ctx.claims.orgId))
        throw new Error("Member total unavailable");
      return page.total;
    }),
    listAll((cursor) => ctx.client.shifts.adminList({ year, cursor })).then((rows) => {
      if (rows.some((row) => row.orgId !== ctx.claims.orgId || row.year !== year))
        throw new Error("Shift scope mismatch");
      const published = rows.filter((row) => row.isPublished === true);
      return {
        filled: published.reduce(
          (total, row) =>
            total +
            row.shiftSignups.filter(
              (signup) =>
                !signup.canceledAt &&
                !signup.waitlistedAt &&
                !["canceled", "cancelled", "waitlisted"].includes(signup.status ?? ""),
            ).length,
          0,
        ),
        capacity: published.some((row) => row.maxSlots === null)
          ? null
          : published.reduce((total, row) => total + (row.maxSlots ?? 0), 0),
      };
    }),
  ]);
  for (const [section, result] of [
    ["applications", applications],
    ["members", members],
    ["shifts", shifts],
  ] as const) {
    if (result.status === "rejected")
      Sentry.captureException(result.reason, { tags: { kind: "playaos", op: "admin-dashboard", section } });
  }
  return {
    year,
    applications: applications.status === "fulfilled" ? applications.value : null,
    memberCount: members.status === "fulfilled" ? members.value : null,
    shifts: shifts.status === "fulfilled" ? shifts.value : null,
  };
}
