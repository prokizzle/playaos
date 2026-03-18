/**
 * Members management — list, search, filter, and manage camp members.
 *
 * TODO: Implement via API:
 * - Searchable/filterable member table
 * - Member detail view (profile, payments, shelter, shifts)
 * - Role management (promote/demote)
 * - Bulk actions (email, export)
 */
export default function MembersPage() {
  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-bold text-2xl">Members</h1>
        <button type="button" className="btn btn-primary">
          Add Member
        </button>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Member list will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
