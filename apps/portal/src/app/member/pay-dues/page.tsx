/**
 * Pay Dues — camp dues payment page.
 *
 * TODO: Implement via API:
 * - Outstanding balance display
 * - Payment form (Givebutter integration)
 * - Payment history
 * - Receipt download
 */
export default function PayDuesPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Pay Dues</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Payment information will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
