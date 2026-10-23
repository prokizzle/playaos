import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { Archive } from "lucide-react";
import type { Metadata } from "next";

import { PageHeader } from "@/components/page-header";
import { requireAuth } from "@/lib/errors/helpers";
import { redirectToPlayaosPortal } from "@/lib/playaos/dispositions";
import { requireAdminProfile } from "@/lib/queries/profiles";
import { createServiceClient } from "@/lib/supabase/server";

import { STATUS_BADGE } from "../../constants";
import { LessonsLearnedField } from "./lessons-learned-field";

interface Props {
  params: Promise<{ year: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { year } = await params;
  return { title: `${year} | Year Archive | Bookkeeping` };
}

export default async function YearDetailPage({ params }: Props) {
  const { year: yearStr } = await params;
  redirectToPlayaosPortal(`/admin/bookkeeping/archive/${encodeURIComponent(yearStr)}`);
  const year = parseInt(yearStr, 10);
  if (Number.isNaN(year)) notFound();

  const user = await requireAuth();
  const supabase = createServiceClient();
  try {
    await requireAdminProfile(supabase, user.id);
  } catch {
    redirect("/member/dashboard");
  }

  const { data: campYear } = await supabase.from("camp_years").select("*").eq("year", year).single();
  if (!campYear) notFound();

  const [members, dates] = await Promise.all([
    supabase.from("member_camp_years").select("id", { count: "exact", head: true }).eq("year", year),
    supabase.from("important_dates").select("id", { count: "exact", head: true }).eq("year", year),
  ]);

  const badge = STATUS_BADGE[campYear.status] ?? { className: "badge-ghost", label: campYear.status };

  return (
    <div className="space-y-6">
      <div>
        <Link
          href="/admin/bookkeeping/archive"
          className="flex items-center gap-1 text-base-content/50 text-sm hover:text-base-content"
        >
          <Archive className="h-3 w-3" />
          Year Archive
        </Link>
        <div className="mt-2 flex items-center gap-3">
          <PageHeader title={String(year)} />
          <span className={`badge ${badge.className}`}>{badge.label}</span>
        </div>
        <Link href="/admin/bookkeeping/active-year" className="mt-1 text-primary text-sm hover:underline">
          Manage lifecycle →
        </Link>
      </div>
      <div className={`alert text-sm ${campYear.status === "finalized" ? "alert-info" : "alert-warning"}`}>
        <span>
          {campYear.status === "finalized"
            ? "Historical snapshot: this year is finalized and intended for reference."
            : "This year is not finalized yet. Use Active Year to complete close/rollover operations."}
        </span>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 gap-4">
        {[
          { label: "Members", value: members.error ? 0 : (members.count ?? 0) },
          { label: "Dates", value: dates.error ? 0 : (dates.count ?? 0) },
        ].map(({ label, value }) => (
          <div key={label} className="rounded-lg border border-base-300 bg-base-100 px-4 py-3 text-center">
            <div className="font-bold text-2xl">{value}</div>
            <div className="text-base-content/60 text-xs">{label}</div>
          </div>
        ))}
      </div>

      {/* Lessons Learned */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-6">
        <h2 className="font-semibold text-lg">Lessons Learned</h2>
        <p className="mt-1 text-base-content/60 text-sm">Notes captured for future planning.</p>
        <LessonsLearnedField year={year} initialText={campYear.lessons_learned ?? ""} />
      </div>

      {/* Post-Burn Surveys */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-6">
        <h2 className="font-semibold text-lg">Post-Burn Surveys</h2>
        <p className="mt-1 text-base-content/60 text-sm">Survey responses collected after camp.</p>
        <p className="mt-4 text-base-content/40 text-sm italic">Coming soon</p>
      </div>

      {/* Reports */}
      <div className="rounded-lg border border-base-300 bg-base-100 p-6">
        <h2 className="font-semibold text-lg">Reports</h2>
        <p className="mt-1 text-base-content/60 text-sm">Year-end summaries and analysis.</p>
        <p className="mt-4 text-base-content/40 text-sm italic">Coming soon</p>
      </div>
    </div>
  );
}
