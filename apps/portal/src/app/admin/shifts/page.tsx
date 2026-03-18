/**
 * Shifts management — camp shift scheduling and coverage.
 *
 * TODO: Implement via API:
 * - Shift calendar view
 * - Shift creation and editing
 * - Member sign-up and assignment
 * - Coverage tracking and gaps
 */
export default function ShiftsPage() {
  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shifts</h1>
        <button type="button" className="btn btn-primary">
          Create Shift
        </button>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Shift schedule will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
