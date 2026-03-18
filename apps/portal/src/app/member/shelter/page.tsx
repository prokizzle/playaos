/**
 * Shelter — view shelter assignment and details.
 *
 * TODO: Implement via API:
 * - Current shelter assignment
 * - Shelter details (name, type, capacity, location)
 * - Shelter-mates list
 * - Request shelter change
 */
export default function ShelterPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">My Shelter</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Shelter assignment will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
