import { Suspense } from "react";

import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { requireOrgContext } from "@playa-os/portal-auth/context";
import { Card } from "@playaos/ui-kit";
import { and, eq } from "drizzle-orm";
import { ExternalLink, Flame } from "lucide-react";

import { requireEventFeature } from "@/lib/event-features";

import { getPlayaResources, type PlayaResource } from "./actions";

const CATEGORY_LABELS: Record<string, { title: string; description: string }> = {
  principles: { title: "Principles", description: "The guiding philosophy of Burning Man" },
  guides: { title: "Guides & Reading", description: "Essential resources and information" },
  newbie: { title: "First Timer Resources", description: "Especially helpful for your first burn" },
  tips: { title: "Tips & Best Practices", description: "Wisdom from experienced burners" },
};

const CATEGORY_ORDER = ["principles", "guides", "newbie", "tips"];

function ResourceCard({ resource }: { resource: PlayaResource }) {
  const Wrapper = resource.external_url ? "a" : "div";
  const linkProps = resource.external_url
    ? { href: resource.external_url, target: "_blank" as const, rel: "noopener noreferrer" }
    : {};

  return (
    <Wrapper {...linkProps} className="card card-border bg-base-100 transition-shadow hover:shadow-md">
      <div className="card-body flex-row items-center gap-3 p-4">
        {resource.icon && <span className="text-2xl">{resource.icon}</span>}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="font-semibold">{resource.title}</h3>
            {resource.first_timer_only && <span className="badge badge-xs badge-info">First Timer</span>}
          </div>
          {resource.summary && <p className="text-base-content/60 text-sm">{resource.summary}</p>}
        </div>
        {resource.external_url && <ExternalLink className="h-4 w-4 shrink-0 text-base-content/40" />}
      </div>
    </Wrapper>
  );
}

async function ResourceLinks({ isFirstTimer }: { isFirstTimer: boolean }) {
  const resources = await getPlayaResources(isFirstTimer);

  if (resources.length === 0) {
    return (
      <a
        href="https://burningman.org/about-us/10-principles/"
        target="_blank"
        rel="noopener noreferrer"
        className="card card-border bg-base-100 transition-shadow hover:shadow-md"
      >
        <div className="card-body flex-row items-center gap-3 p-4">
          <Flame className="h-6 w-6 text-warning" />
          <div className="flex-1">
            <h3 className="font-semibold">The 10 Principles</h3>
            <p className="text-base-content/60 text-sm">The guiding philosophy of Burning Man</p>
          </div>
          <ExternalLink className="h-4 w-4 text-base-content/40" />
        </div>
      </a>
    );
  }

  // Group by category
  const grouped = CATEGORY_ORDER.map((cat) => ({
    category: cat,
    ...CATEGORY_LABELS[cat],
    resources: resources.filter((r) => r.category === cat),
  })).filter((g) => g.resources.length > 0);

  return (
    <div className="space-y-6">
      {grouped.map((group) => (
        <div key={group.category}>
          <div className="mb-3">
            <h2 className="font-semibold text-lg">{group.title}</h2>
            <p className="text-base-content/60 text-sm">{group.description}</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {group.resources.map((resource) => (
              <ResourceCard key={resource.id} resource={resource} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default async function PlayaResourcesPage() {
  const { profileId, orgId } = await requireOrgContext();
  await requireEventFeature("PlayaResources", "member");

  // Check if member is a first-timer (never been to Burning Man before)
  const profile = await dbAdmin.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { burningManBefore: true },
  });

  const isFirstTimer = profile?.burningManBefore === false;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Playa Resources</h1>
        <p className="text-base-content/60">Guides, tips, and tools for your Burning Man experience</p>
      </div>

      <Card title="Resources">
        <Suspense fallback={<div className="skeleton h-16 w-full" />}>
          <ResourceLinks isFirstTimer={isFirstTimer} />
        </Suspense>
      </Card>
    </div>
  );
}
