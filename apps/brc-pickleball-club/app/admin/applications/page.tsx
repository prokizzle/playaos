import { redirect } from "next/navigation";
import Link from "next/link";
import { PageHeader } from "@playaos/ui";
import type { ApplicationStatus } from "@playaos/api-client";
import { getSession } from "@/lib/playaos/session";
import { loadApplicationQueue } from "./actions";
import { ApplicationTable } from "./application-table";

export const dynamic = "force-dynamic";
export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string }>;
}) {
  if (!(await getSession())) redirect("/sign-in?return_to=/admin/applications");
  const params = await searchParams;
  const filters = {
    ...(params.status ? { status: params.status as ApplicationStatus } : {}),
    ...(params.q ? { q: params.q } : {}),
  };
  const result = await loadApplicationQueue(filters);
  return (
    <div>
      <PageHeader title="Applications" className="mb-6" titleClassName="font-bold text-2xl text-court" />
      <form className="mb-6 flex flex-wrap items-end gap-3">
        <label className="form-control">
          <span className="label-text">Search applicants</span>
          <input name="q" defaultValue={params.q} className="input input-bordered" />
        </label>
        <label className="form-control">
          <span className="label-text">Status</span>
          <select name="status" defaultValue={params.status ?? ""} className="select select-bordered">
            <option value="">All statuses</option>
            {["pending", "invite_sent", "interview_scheduled", "interviewed", "approved", "rejected", "waitlisted"].map(
              (status) => (
                <option key={status} value={status}>
                  {status.replaceAll("_", " ")}
                </option>
              ),
            )}
          </select>
        </label>
        <button className="btn btn-primary" type="submit">
          Filter
        </button>
      </form>
      {result.ok ? (
        <ApplicationTable applications={result.value} filters={filters} />
      ) : (
        <p role="alert">{result.error}</p>
      )}
      <p className="mt-6 text-sm text-base-content/60">
        Historical SheetDB import remains unavailable. Existing records remain in their source systems. Review the{" "}
        <Link href="/admin/applications/reconciliation" className="link">
          read-only reconciliation report
        </Link>{" "}
        before planning any migration.
      </p>
    </div>
  );
}
