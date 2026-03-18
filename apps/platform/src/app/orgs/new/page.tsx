// TODO: Implement org creation form
// TODO: Use API client to POST new org (replaces direct DB insert + Clerk org creation)
// TODO: Validate slug uniqueness via API
// TODO: Redirect to /orgs/[orgId] on success

export default function NewOrgPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="mb-6 font-bold text-2xl">Register a New Camp</h1>

      <div className="card bg-base-100 shadow-sm">
        <div className="card-body">
          {/* TODO: Replace with real form using @playa-os/api-client */}
          <form className="space-y-4">
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="name">
                Camp Name
              </label>
              <input
                id="name"
                type="text"
                placeholder="My Awesome Camp"
                className="input input-bordered w-full"
                required
              />
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="slug">
                Subdomain
              </label>
              <div className="flex items-center gap-2">
                <input id="slug" type="text" placeholder="my-camp" className="input input-bordered flex-1" required />
                <span className="text-base-content/60 text-sm">.playaos.app</span>
              </div>
            </fieldset>

            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="description">
                Description
              </label>
              <textarea
                id="description"
                placeholder="Tell us about your camp..."
                className="textarea textarea-bordered w-full"
                rows={3}
              />
            </fieldset>

            <div className="card-actions justify-end">
              <button type="submit" className="btn btn-primary">
                Create Camp
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
