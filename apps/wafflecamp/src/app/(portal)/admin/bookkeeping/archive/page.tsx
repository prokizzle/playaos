import Link from "next/link";
import { redirect } from "next/navigation";

import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { requireAuth } from "@/lib/errors/helpers";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";

import { STATUS_BADGE } from "../constants";

export const metadata: Metadata = {
  title: "Year Archive | Bookkeeping",
};

export default async function YearArchivePage() {
  redirectToPlayaosPortal("/admin/bookkeeping/archive");
  const user = await requireAuth();
  const supabase = createServiceClient();
  try {
    await requireAdminProfile(supabase, user.id);
  } catch {
    redirect("/member/dashboard");
  }

  const { data: years } = await supabase.from("camp_years").select("*").order("year", { ascending: false });
  const yearList = years ?? [];

  const countResults = await Promise.all(
    yearList.map((y) =>
      supabase.from("member_camp_years").select("id", { count: "exact", head: true }).eq("year", y.year),
    ),
  );
  const memberCounts: Record<number, number> = Object.fromEntries(
    yearList.map((y, i) => [y.year, countResults[i].count ?? 0]),
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Year Archive" subtitle="Browse records for any camp year." />
      <div role="alert" className="alert alert-info">
        <span className="text-sm">
          Archived years are read-only historical context. Use{" "}
          <Link href="/admin/bookkeeping/active-year" className="link">
            Active Year
          </Link>{" "}
          for close and rollover actions.
        </span>
      </div>

      <div className="overflow-hidden rounded-lg border border-base-300">
        <table className="table w-full">
          <thead>
            <tr className="bg-base-200">
              <th>Year</th>
              <th>Status</th>
              <th>Members</th>
              <th>Opened</th>
              <th>Closed</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {yearList.map((y) => {
              const badge = STATUS_BADGE[y.status] ?? { className: "badge-ghost", label: y.status };
              return (
                <tr key={y.year} className="hover">
                  <td className="font-semibold">{y.year}</td>
                  <td>
                    <span className={`badge badge-sm ${badge.className}`}>{badge.label}</span>
                  </td>
                  <td>{memberCounts[y.year] ?? 0}</td>
                  <td className="text-base-content/60 text-sm">
                    {y.started_at ? new Date(y.started_at).toLocaleDateString() : "—"}
                  </td>
                  <td className="text-base-content/60 text-sm">
                    {y.finalized_at ? new Date(y.finalized_at).toLocaleDateString() : "—"}
                  </td>
                  <td>
                    <Link href={`/admin/bookkeeping/archive/${y.year}`} className="btn btn-ghost btn-xs">
                      View →
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {yearList.length === 0 && <div className="p-8 text-center text-base-content/50">No camp years found.</div>}
      </div>
    </div>
  );
}
