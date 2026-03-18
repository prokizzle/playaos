/**
 * Payments management — dues, fees, and payment tracking.
 *
 * TODO: Implement via API:
 * - Payment ledger with filters
 * - Outstanding balance tracking
 * - Payment recording and reconciliation
 * - Givebutter integration status
 */
export default function PaymentsPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Payments</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Payment records will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
