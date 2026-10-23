import { Suspense } from "react";
import { PageHeader } from "@playaos/ui";

import { listApplications } from "@/lib/playaos/applications";
import { sheetdbRowsByEmail, type SheetdbRow } from "@/lib/sheetdb/read";
import { backfillFromSheetdb } from "./actions";
import { ApplicationTable } from "./application-table";

export const dynamic = "force-dynamic";

export default async function ApplicationsPage() {
  const [apps, sheetdbByEmail] = await Promise.all([
    listApplications({ year: new Date().getFullYear() }),
    // SheetDB read is best-effort — never block the page if it's down.
    sheetdbRowsByEmail().catch(() => new Map<string, SheetdbRow>()),
  ]);

  // Zero state: no PlayaOS applications yet, but SheetDB has legacy rows from
  // the interest form. Offer a one-time, idempotent backfill into PlayaOS.
  const zeroState = apps.length === 0 && sheetdbByEmail.size > 0;

  return (
    <div>
      <PageHeader
        title="Applications"
        className="mb-6"
        titleClassName="font-bold text-2xl text-court"
      />
      {zeroState ? (
        <div className="rounded-lg border border-court/15 bg-court/5 p-6">
          <h2 className="font-semibold text-base text-court">
            No PlayaOS applications yet
          </h2>
          <p className="mt-2 text-sm text-court/80">
            SheetDB has {sheetdbByEmail.size} legacy application
            {sheetdbByEmail.size === 1 ? "" : "s"} from the interest form. Run a
            one-time backfill to mirror them into PlayaOS so triage actions
            (approve / reject / waitlist) operate against the source of truth.
          </p>
          <form action={backfillFromSheetdb} className="mt-4">
            <button
              type="submit"
              className="rounded-md bg-court px-3 py-2 text-sm text-cream hover:bg-court/90"
            >
              Backfill {sheetdbByEmail.size} application
              {sheetdbByEmail.size === 1 ? "" : "s"} from SheetDB → PlayaOS
            </button>
          </form>
        </div>
      ) : (
        <Suspense fallback={<p className="text-court/50">Loading...</p>}>
          <ApplicationTable applications={apps} />
        </Suspense>
      )}
    </div>
  );
}
