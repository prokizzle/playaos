import { requires } from "@/lib/contracts";
import { requireAuth } from "@/lib/errors/helpers";
import { createServiceClient } from "@/lib/supabase/server";

export default async function AdminCmsAccountsPage() {
  const user = await requireAuth();

  const supabase = createServiceClient();
  const { data: currentProfile } = await supabase.from("profiles").select("role").eq("id", user.id).single();

  requires(currentProfile?.role === "super_admin", "Super admin access required");

  return (
    <div className="container space-y-6 py-6">
      <div>
        <h1 className="font-bold text-2xl">Content</h1>
        <p className="text-base-content/60">
          Payload CMS has been removed. Member-facing and legal content is driven by in-app constants and can be managed
          in Storyblok when integrated.
        </p>
      </div>
    </div>
  );
}
