import { Suspense } from "react";

import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { db } from "@playa-os/db/client";
import { campYears } from "@playa-os/db/schema";
import { requireAdminContext } from "@playa-os/portal-auth/context";
import { hasAdminRole } from "@playa-os/portal-auth/roles";
import { and, eq } from "drizzle-orm";
import type { Metadata } from "next";

import { ExportButton } from "../../components/export-button";
import { YearSummaryCards } from "../../components/year-summary-cards";

export async function generateMetadata({ params }: { params: Promise<{ year: string }> }): Promise<Metadata> {
  const { year } = await params;
  return { title: `${year} Archive | Bookkeeping` };
}

export default async function YearArchiveDetailPage({ params }: { params: Promise<{ year: string }> }) {
  const hasFinance = await hasAdminRole("finance");
  if (!hasFinance) {
    redirect("/admin/dashboard");
  }

  const { orgId } = await requireAdminContext();
  const { year: yearParam } = await params;
  const year = Number(yearParam);

  if (!Number.isFinite(year)) {
    notFound();
  }

  // Validate year exists and is finalized
  const campYear = await db.query.campYears.findFirst({
    where: and(eq(campYears.year, year), eq(campYears.orgId, orgId)),
  });

  if (!campYear || campYear.status !== "finalized") {
    notFound();
  }

  return (
    <div className="container space-y-6 py-6">
      <div className="flex items-center justify-between">
        <div>
          <div className="breadcrumbs text-sm">
            <ul>
              <li>
                <Link href="/admin/bookkeeping/archive">Year Archive</Link>
              </li>
              <li>{year}</li>
            </ul>
          </div>
          <h1 className="font-bold text-2xl">{year} Financial Summary</h1>
          <p className="text-base-content/70">
            Finalized{" "}
            {campYear.finalizedAt
              ? new Date(campYear.finalizedAt).toLocaleDateString("en-US", {
                  year: "numeric",
                  month: "long",
                  day: "numeric",
                })
              : "—"}
          </p>
        </div>
        <div className="flex gap-2">
          <ExportButton year={year} />
        </div>
      </div>

      <Suspense fallback={<div className="skeleton h-32 w-full" />}>
        <YearSummaryCards orgId={orgId} year={year} />
      </Suspense>

      {campYear.lessonsLearned && (
        <div className="card bg-base-200">
          <div className="card-body">
            <h2 className="card-title text-lg">Lessons Learned</h2>
            <p className="whitespace-pre-wrap">{campYear.lessonsLearned}</p>
          </div>
        </div>
      )}
    </div>
  );
}
