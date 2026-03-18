/**
 * Documents management — camp documents, waivers, and e-signatures.
 *
 * TODO: Implement via API:
 * - Document upload and management
 * - Required document configuration
 * - E-signature tracking per member
 * - Document signing status overview
 */
export default function DocumentsPage() {
  return (
    <div>
      <div className="mb-6 flex items-center justify-between">
        <h1 className="font-bold text-2xl">Documents</h1>
        <button type="button" className="btn btn-primary">
          Upload Document
        </button>
      </div>

      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <p className="text-base-content/60">Document management will be loaded from the API.</p>
        </div>
      </div>
    </div>
  );
}
