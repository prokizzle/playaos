/**
 * Applications management — review and process camp applications.
 *
 * TODO: Implement via API:
 * - Application queue with status filters
 * - Application detail review
 * - Approve/reject/waitlist actions
 * - Interview scheduling integration
 */
export default function ApplicationsPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Applications</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Application queue will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
