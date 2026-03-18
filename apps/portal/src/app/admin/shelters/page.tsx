/**
 * Shelters management — camp shelter layout and assignments.
 *
 * TODO: Implement via API:
 * - Shelter map/grid view
 * - Shelter creation and editing
 * - Member assignment to shelters
 * - Occupancy tracking
 */
export default function SheltersPage() {
  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-bold text-2xl">Shelters</h1>
        <button type="button" className="btn btn-primary">
          Add Shelter
        </button>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Shelter management will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
