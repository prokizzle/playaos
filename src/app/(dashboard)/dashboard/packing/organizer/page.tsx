import Link from "next/link";

import { listContainers, listPersonalItems } from "@playa-os/db";
import { ArrowLeft } from "lucide-react";

import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

import { AddContainerButton, AddItemButton, ContainerSelect, OrganizerTabs, ToggleItemButton } from "./client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Packing Organizer — PlayaOS",
};

export default async function OrganizerPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const account = await requirePublicAccount();
  const { tab = "packing" } = await searchParams;
  const [containers, items] = await Promise.all([listContainers(account.id), listPersonalItems(account.id)]);

  const needItems = items.filter((i: { status: string }) => i.status === "need");

  return (
    <div className="space-y-8">
      <div className="flex items-center gap-4">
        <Link
          href="/dashboard/packing"
          className="inline-flex items-center gap-1.5 text-base-content/60 text-sm hover:text-base-content"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Catalog
        </Link>
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1.5 text-base-content/60 text-sm hover:text-base-content"
        >
          Dashboard
        </Link>
      </div>

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-semibold text-2xl text-base-content">My packing</h1>
          <p className="mt-1 text-base-content/60">
            Personal packing list. Add items, check them off, assign to containers.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          <AddContainerButton />
          <AddItemButton />
        </div>
      </div>

      <OrganizerTabs active={tab} />

      {tab === "packing" ? (
        <ItemList items={items} containers={containers} />
      ) : tab === "shopping" ? (
        <ItemList items={needItems} containers={containers} />
      ) : (
        <OrganizerView items={items} containers={containers} />
      )}
    </div>
  );
}

function ItemList({
  items,
  containers,
}: {
  items: Awaited<ReturnType<typeof listPersonalItems>>;
  containers: Awaited<ReturnType<typeof listContainers>>;
}) {
  if (items.length === 0) return <p className="text-base-content/50 text-sm">No items yet. Add your first item!</p>;

  return (
    <div className="space-y-2">
      {items.map((item) => (
        <div key={item.id} className="card bg-base-100 shadow-sm">
          <div className="card-body gap-1 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <ToggleItemButton itemId={item.id} status={item.status} />
                <span className={item.status === "have" ? "text-base-content/50 text-sm line-through" : "text-sm"}>
                  {item.name}
                </span>
                <span className="badge badge-ghost badge-xs">{item.category}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="text-base-content/60 text-xs">
                  {item.qty > 1 ? `${item.qty}× ` : ""}
                  {item.unit ?? ""}
                </span>
                <ContainerSelect itemId={item.id} containerId={item.containerId} containers={containers} />
              </div>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function OrganizerView({
  items,
  containers,
}: {
  items: Awaited<ReturnType<typeof listPersonalItems>>;
  containers: Awaited<ReturnType<typeof listContainers>>;
}) {
  return (
    <div className="space-y-6">
      {containers.map((container) => {
        const containerItems = items.filter((i) => i.containerId === container.id);
        return (
          <div key={container.id} className="card bg-base-100 shadow-sm">
            <div className="card-body gap-2 p-4">
              <h3 className="font-medium text-base-content text-sm">
                {container.name}
                <span className="ml-2 font-normal text-base-content/50 text-xs">
                  {container.type} {container.size ? `· ${container.size}` : ""}
                </span>
              </h3>
              {containerItems.length === 0 ? (
                <p className="text-base-content/50 text-xs">Empty — assign items above.</p>
              ) : (
                <ul className="space-y-1">
                  {containerItems.map((item) => (
                    <li key={item.id} className="flex items-center gap-2 text-sm">
                      <span className="badge badge-success badge-xs" />
                      {item.name}
                      <span className="text-base-content/60 text-xs">
                        {item.qty > 1 ? `${item.qty}× ` : ""}
                        {item.unit ?? ""}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        );
      })}
      {items.filter((i) => !i.containerId).length > 0 ? (
        <div className="card bg-base-100 shadow-sm">
          <div className="card-body gap-2 p-4">
            <h3 className="font-medium text-base-content/50 text-sm">Unassigned</h3>
            <ul className="space-y-1">
              {items
                .filter((i) => !i.containerId)
                .map((item) => (
                  <li key={item.id} className="flex items-center gap-2 text-sm">
                    {item.name}
                  </li>
                ))}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}
