/**
 * Documents — view and sign required camp documents.
 *
 * TODO: Implement via API:
 * - List of required documents
 * - Document signing status
 * - E-signature flow
 * - Document download
 */
export default function MemberDocumentsPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Documents</h1>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Required documents will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
