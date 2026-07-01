import Link from "next/link";

import { listPackingCatalogItems, listPackingCategories } from "@playa-os/db";
import { ArrowLeft } from "lucide-react";

import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

import { CategoryFilter, SubmitItemButton, VoteButtons } from "./client";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Packing — PlayaOS",
};

export default async function PackingPage({ searchParams }: { searchParams: Promise<{ category?: string }> }) {
  const account = await requirePublicAccount();
  const { category } = await searchParams;
  const [items, categories] = await Promise.all([
    listPackingCatalogItems({ category, supabaseUserId: account.id }),
    listPackingCategories(),
  ]);

  return (
    <div className="space-y-8">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-base-content/60 text-sm hover:text-base-content"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to dashboard
      </Link>

      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-semibold text-2xl text-base-content">Packing catalog</h1>
          <p className="mt-1 text-base-content/60">Crowdsourced playa essentials. Vote items up or submit your own.</p>
        </div>
        <SubmitItemButton />
      </div>

      <CategoryFilter categories={categories} active={category} />

      {items.length === 0 ? (
        <p className="text-base-content/50 text-sm">
          No items yet{category ? ` in "${category}"` : ""}. Submit the first one!
        </p>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.id} className="card bg-base-100 shadow-sm">
              <div className="card-body gap-2 p-4">
                <div className="flex items-start gap-3">
                  <VoteButtons itemId={item.id} score={item.voteScore} userVote={item.userVote} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-medium text-base-content text-sm">{item.name}</h3>
                      <span className="badge badge-ghost badge-xs">{item.category}</span>
                      {item.defaultQty > 1 || item.unit ? (
                        <span className="text-base-content/50 text-xs">
                          {item.defaultQty > 1 ? `${item.defaultQty}× ` : ""}
                          {item.unit ?? ""}
                        </span>
                      ) : null}
                    </div>
                    {item.description ? (
                      <p className="mt-1 text-base-content/60 text-xs line-clamp-2">{item.description}</p>
                    ) : null}
                    {item.tags.length > 0 ? (
                      <div className="mt-2 flex flex-wrap gap-1">
                        {item.tags.map((tag) => (
                          <span key={tag} className="badge badge-outline badge-xs">
                            {tag}
                          </span>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
