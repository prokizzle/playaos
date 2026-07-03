import { getFlaggedListings } from "@playa-os/db";

import { requirePlatformStaff } from "@/lib/platform-auth";

import { ModerationQueue } from "./moderation-client";

// Live moderation state — never statically cached.
export const dynamic = "force-dynamic";

export default async function ModerationPage() {
  await requirePlatformStaff();
  const { items, truncated } = await getFlaggedListings();

  return (
    <div className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="font-semibold text-2xl">Marketplace moderation</h1>
      <p className="mt-2 text-base-content/70">
        Public listings that have been flagged. Auto-hidden listings are removed from browse until you restore or remove
        them.
      </p>
      {truncated ? (
        <p className="mt-2 text-warning text-sm">
          Showing the first {items.length} flagged listings — more remain than the queue displays.
        </p>
      ) : null}
      <ModerationQueue items={items} />
    </div>
  );
}
