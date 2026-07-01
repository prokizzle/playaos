import { requireOrgContext } from "@playa-os/portal-auth/context";

import { ListingForm } from "./listing-form";

export default async function NewCampListingPage() {
  const { email } = await requireOrgContext();

  return (
    <div className="mx-auto max-w-2xl space-y-6 py-6">
      <div>
        <h1 className="font-bold text-3xl">Post a listing</h1>
        <p className="text-base-content/60">Visible only to members of your camp.</p>
      </div>
      <ListingForm defaultReplyEmail={email ?? ""} />
    </div>
  );
}
