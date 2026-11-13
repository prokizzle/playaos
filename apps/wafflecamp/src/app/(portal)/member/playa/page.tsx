import { Suspense } from "react";

import { redirect } from "next/navigation";

import { Calendar, ExternalLink, Palette } from "lucide-react";

import { redirectToPortalInSelectedScope } from "@/components/member/selected-scope-portal-redirect";
import { globalBackend } from "@/lib/playaos/flag";
import { getProfileById } from "@/lib/queries";
import { createClient } from "@/lib/supabase/server";

import { getPlayaArt, getPlayaEvents, getPlayaResources, type PlayaResource } from "./actions";
import { ArtGrid } from "./art-grid";
import { EventList } from "./event-list";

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
          <span className="text-2xl">🔥</span>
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
  // The portal gates the page on the selected event's features: open it in the scope this shell renders.
  if (globalBackend() === "playaos") return redirectToPortalInSelectedScope("/member/playa");
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  // Check if member is a first-timer (never been to Burning Man before)
  const { data: profile } = await getProfileById(supabase, user.id, "burning_man_before");

  const isFirstTimer = profile?.burning_man_before === false;
  const apiKey = process.env.BURNING_MAN_API_KEY;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-3xl">Playa Resources</h1>
        <p className="text-base-content/60">Guides, tips, and tools for your Burning Man experience</p>
      </div>

      <Suspense fallback={<div className="skeleton h-16 w-full" />}>
        <ResourceLinks isFirstTimer={isFirstTimer} />
      </Suspense>

      {apiKey ? (
        <div role="tablist" className="tabs tabs-bordered">
          <input type="radio" name="playa_tabs" role="tab" className="tab" aria-label="Events" defaultChecked />
          <div role="tabpanel" className="tab-content p-4">
            <div className="mb-4 flex items-center gap-2">
              <Calendar className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">What Where When</h2>
            </div>
            <Suspense fallback={<div className="skeleton h-64 w-full" />}>
              <EventListWrapper />
            </Suspense>
          </div>

          <input type="radio" name="playa_tabs" role="tab" className="tab" aria-label="Art Installations" />
          <div role="tabpanel" className="tab-content p-4">
            <div className="mb-4 flex items-center gap-2">
              <Palette className="h-5 w-5 text-primary" />
              <h2 className="font-semibold text-lg">Art Installations</h2>
            </div>
            <Suspense fallback={<div className="skeleton h-64 w-full" />}>
              <ArtListWrapper />
            </Suspense>
          </div>
        </div>
      ) : (
        <div className="alert alert-warning">
          <div>
            <h3 className="font-semibold">API Key Required</h3>
            <p className="text-sm">
              To access Burning Man events and art data, an admin needs to configure the BURNING_MAN_API_KEY environment
              variable. Request an API key at{" "}
              <a
                href="https://api.burningman.org"
                target="_blank"
                rel="noopener noreferrer"
                className="link link-primary"
              >
                api.burningman.org
              </a>
            </p>
          </div>
        </div>
      )}
    </div>
  );
}

async function EventListWrapper() {
  const events = await getPlayaEvents();
  return <EventList events={events} />;
}

async function ArtListWrapper() {
  const art = await getPlayaArt();
  return <ArtGrid art={art} />;
}
