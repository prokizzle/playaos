/**
 * Email management — compose and send emails to camp members.
 *
 * TODO: Implement via API:
 * - Email composer with rich text
 * - Recipient selection (all, role-based, custom)
 * - Email template management
 * - Sent email history
 * - Email delivery status tracking
 */
export default function EmailPage() {
  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-bold text-2xl">Email</h1>
        <button type="button" className="btn btn-primary">
          Compose
        </button>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Email management will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
