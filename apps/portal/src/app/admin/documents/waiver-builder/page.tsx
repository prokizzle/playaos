import { requireAdminContext } from "@playa-os/portal-auth/context";
import { getWaiverVars } from "@playa-os/portal-data/waivers/vars";
import type { Metadata } from "next";

import { WAIVER_TEMPLATES } from "@/lib/waivers/templates";

import { publishWaiver } from "./actions";
import { WaiverChat } from "./waiver-chat";

export const metadata: Metadata = {
  title: "Waiver Builder | Admin",
  description: "Create and customize waivers with AI assistance",
};

export default async function WaiverBuilderPage() {
  const { orgId } = await requireAdminContext();
  const waiverVars = await getWaiverVars(orgId);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Waiver Builder</h1>
        <p className="mt-1 text-base-content/60">Create and customize waivers with AI assistance</p>
      </div>

      <WaiverChat
        templates={WAIVER_TEMPLATES.map((t) => ({
          slug: t.slug,
          name: t.name,
          description: t.description,
          category: t.category,
          content: t.content,
        }))}
        vars={waiverVars}
        actions={{ publishWaiver }}
      />
    </div>
  );
}
