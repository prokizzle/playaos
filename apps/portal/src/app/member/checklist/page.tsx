/**
 * Checklist — member onboarding and pre-event checklist.
 *
 * TODO: Implement via API:
 * - Checklist items with completion status
 * - Auto-populated from onboarding gates
 * - Manual task items
 * - Progress indicator
 */
export default function ChecklistPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Checklist</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Checklist items will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
