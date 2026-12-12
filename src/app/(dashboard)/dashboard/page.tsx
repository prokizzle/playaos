import Link from "next/link";

import { listUserCamps } from "@playa-os/db";
import type { LucideIcon } from "lucide-react";
import {
  ChevronRight,
  ClipboardList,
  ExternalLink,
  KeyRound,
  LayoutDashboard,
  Plus,
  Sparkles,
  Store,
  Tent,
} from "lucide-react";

import { requirePublicAccount } from "@/lib/dashboard/require-public-account";
import { getCampPortalUrl, getMarketingAppUrl } from "@/lib/marketing/app-url";
import { CAMP_REQUEST_MAILTO } from "@/lib/marketing/camp-request";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Dashboard",
};

interface DashboardRowProps {
  icon: LucideIcon;
  title: string;
  description: string;
  href: string;
  external?: boolean;
}

function DashboardRow({ icon: Icon, title, description, href, external }: DashboardRowProps) {
  const content = (
    <>
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium text-base-content">{title}</span>
        <span className="block truncate text-base-content/60 text-sm">{description}</span>
      </span>
      {external ? (
        <ExternalLink className="h-4 w-4 shrink-0 text-base-content/40" />
      ) : (
        <ChevronRight className="h-4 w-4 shrink-0 text-base-content/40" />
      )}
    </>
  );

  const className = "flex items-center gap-4 px-4 py-3.5 transition hover:bg-base-200/60";

  return (
    <li>
      {external ? (
        <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
          {content}
        </a>
      ) : (
        <Link href={href} className={className}>
          {content}
        </Link>
      )}
    </li>
  );
}

function DashboardSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="px-1 font-semibold text-base-content/50 text-sm uppercase tracking-wide">{title}</h2>
      <ul className="mt-2 divide-y divide-base-300 overflow-hidden rounded-box border border-base-300 bg-base-100">
        {children}
      </ul>
    </section>
  );
}

export default async function DashboardHomePage() {
  const account = await requirePublicAccount();
  const { camps, isPlatformAdmin } = await listUserCamps(account.id);

  const appUrl = getMarketingAppUrl();
  const greetingName = account.firstName || account.email || "camper";

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <div>
        <h1 className="font-semibold text-2xl text-base-content">Welcome, {greetingName}</h1>
        <p className="mt-1 text-base-content/60">Your PlayaOS home — gift-layer tools, your camps, and more.</p>
      </div>

      <DashboardSection title="Gift tools">
        <DashboardRow
          icon={ClipboardList}
          title="Packing list"
          description="Crowdsourced essentials + your personal packing organizer."
          href="/dashboard/packing"
        />
        <DashboardRow
          icon={Store}
          title="Marketplace"
          description="Your listings and replies from the community marketplace."
          href="/dashboard/marketplace"
        />
      </DashboardSection>

      <DashboardSection title="Your camps">
        {camps.map((camp) => {
          const portalUrl = getCampPortalUrl(camp.slug);
          if (!portalUrl) return null;
          return (
            <DashboardRow
              key={camp.orgId}
              icon={Tent}
              title={camp.name}
              description="Open your camp's portal."
              href={portalUrl}
              external
            />
          );
        })}
        {isPlatformAdmin ? (
          <DashboardRow
            icon={LayoutDashboard}
            title="Platform console"
            description="Manage your organizations on the admin console."
            href={appUrl}
            external
          />
        ) : null}
        <DashboardRow
          icon={Plus}
          title="Request a camp"
          description="Camps are set up by the PlayaOS team — get in touch and we'll provision yours, free."
          href={CAMP_REQUEST_MAILTO}
          external
        />
      </DashboardSection>

      <DashboardSection title="AI & developer">
        <DashboardRow
          icon={Sparkles}
          title="AI app beta"
          description="Use PlayaOS from ChatGPT and Claude — how to connect."
          href="/ai"
        />
        <DashboardRow
          icon={KeyRound}
          title="API & MCP keys"
          description="Personal keys for your CLI and agents."
          href="/dashboard/developer"
        />
      </DashboardSection>
    </div>
  );
}
