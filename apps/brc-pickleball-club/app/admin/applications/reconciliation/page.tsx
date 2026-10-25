import { PageHeader } from "@playaos/ui";
import { loadReconciliationReport } from "./actions";
export const dynamic = "force-dynamic";
export default async function ReconciliationPage() {
  const result = await loadReconciliationReport();
  return (
    <div className="min-w-0 space-y-5">
      <PageHeader title="Application reconciliation" titleClassName="font-bold text-2xl text-court" />
      <p className="text-court/70">
        Read-only dry run. SheetDB is retained. This report cannot import, merge, overwrite, or send notifications.
      </p>
      <p className="text-sm text-court/70">
        Matches compare exact normalized email against current configured-year applications and camp member identities.
        Email is only a candidate match. Historical application years are unknown; submission timestamps do not
        establish a camp year. This is not a full historical audit.
      </p>
      <p className="text-sm text-court/70">
        Principles consent was not collected in legacy SheetDB rows and cannot be reconstructed from this source.
        Missing historical consent remains unknown.
      </p>
      <p className="text-sm text-court/70">
        Omitted or null spreadsheet cells are marked as unknown source fields. Empty display values for these cells do
        not establish a collected answer.
      </p>
      <form action="/admin/applications/reconciliation" method="get">
        <button type="submit" className="btn btn-outline btn-sm">
          Run dry run again
        </button>
      </form>
      {!result.ok ? (
        <p role="alert">{result.error}</p>
      ) : (
        <>
          <p>
            {result.plan.rows.length} source rows · Current camp year {result.plan.year}
          </p>
          <p className="break-all text-xs text-court/60">Snapshot fingerprint: {result.plan.fingerprint}</p>
          <section aria-label="Saved applications without spreadsheet candidate" className="min-w-0 space-y-3">
            <h2 className="font-semibold">Saved applications without spreadsheet candidate</h2>
            <p className="text-sm text-court/70">
              These saved applications have no exact normalized-email candidate in this spreadsheet snapshot. A failed
              or missing mirror is possible; this report does not append or resend anything.
            </p>
            {result.plan.targetOnlyApplications.length === 0 ? (
              <p>None in this snapshot.</p>
            ) : (
              result.plan.targetOnlyApplications.map((app) => (
                <article key={app.id} className="min-w-0 rounded-lg border border-court/15 bg-white p-4">
                  <h3 className="break-words font-medium">
                    {app.name || "Name unavailable"} ({app.email || "Email unavailable"})
                  </h3>
                  <p className="break-all text-xs">Application ID: {app.id}</p>
                  <p className="text-sm">
                    Structured BRC answers: {app.hasStructuredBrcAnswers ? "Available" : "Unavailable"}
                  </p>
                </article>
              ))
            )}
          </section>
          {result.plan.rows.map((row) => (
            <section
              key={`${row.fingerprint}:${row.sourcePosition}`}
              className="min-w-0 space-y-2 rounded-lg border border-court/15 bg-white p-4"
            >
              <h2 className="break-words font-semibold">
                Source row {row.sourcePosition}: {row.source.name} ({row.source.email})
              </h2>
              <p className="text-sm">Submitted: {row.source.submitted_at || "Unknown"}</p>
              <p className="text-sm">Review flags: {row.issues.join(", ")}</p>
              <p className="break-all text-xs">
                Application candidates: {row.applicationIds.join(", ") || "None"} · Member candidates:{" "}
                {row.memberIds.join(", ") || "None"}
              </p>
              <details>
                <summary className="cursor-pointer">Source fields and fidelity</summary>
                <dl>
                  {Object.entries(row.source).map(([field, value]) => (
                    <div key={field} className="py-1">
                      <dt className="font-medium">{field}</dt>
                      <dd className="whitespace-pre-wrap break-words">
                        {Array.isArray(value) ? value.join(", ") : value || "Empty"}
                      </dd>
                    </div>
                  ))}
                </dl>
                {row.differences.map((diff) => (
                  <p key={diff.field} className="whitespace-pre-wrap break-words">
                    {diff.field}: source {String(diff.source)} · saved {String(diff.target)}
                  </p>
                ))}
              </details>
            </section>
          ))}
        </>
      )}
    </div>
  );
}
