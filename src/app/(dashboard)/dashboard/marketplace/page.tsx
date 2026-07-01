import Link from "next/link";

import { listListingsByOwner, listRepliesForOwner } from "@playa-os/db";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { requirePublicAccount } from "@/lib/dashboard/require-public-account";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "My Marketplace — PlayaOS",
};

export default async function DashboardMarketplacePage() {
  const account = await requirePublicAccount();
  const [listings, replies] = await Promise.all([listListingsByOwner(account.id), listRepliesForOwner(account.id)]);

  return (
    <div className="space-y-8">
      <Link
        href="/dashboard"
        className="inline-flex items-center gap-1.5 text-base-content/60 text-sm hover:text-base-content"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to dashboard
      </Link>

      <div>
        <h1 className="font-semibold text-2xl text-base-content">My marketplace</h1>
        <p className="mt-1 text-base-content/60">Your listings and replies from the community marketplace.</p>
      </div>

      <div className="space-y-6">
        <section className="card bg-base-100 shadow-sm">
          <div className="card-body gap-4">
            <div className="flex items-center justify-between">
              <h2 className="card-title text-base">My listings</h2>
              <Link href="/marketplace/new" className="btn btn-primary btn-sm">
                Post a listing
              </Link>
            </div>

            {listings.length === 0 ? (
              <p className="text-base-content/50 text-sm">No listings yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-sm table">
                  <thead>
                    <tr>
                      <th>Title</th>
                      <th>Category</th>
                      <th>Status</th>
                      <th>Price</th>
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {listings.map((listing) => (
                      <tr key={listing.id}>
                        <td className="max-w-48 truncate">{listing.title}</td>
                        <td className="text-base-content/60 text-xs">{listing.category.replaceAll("_", " ")}</td>
                        <td>
                          {listing.status === "active" ? (
                            <span className="badge badge-success badge-xs">Active</span>
                          ) : (
                            <span className="badge badge-ghost badge-xs">{listing.status}</span>
                          )}
                        </td>
                        <td className="text-base-content/60 text-xs">
                          {listing.price != null ? `$${listing.price}` : "—"}
                        </td>
                        <td>
                          <Link
                            href={`/marketplace/${listing.id}`}
                            className="btn btn-ghost btn-xs gap-1"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            View
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <section className="card bg-base-100 shadow-sm">
          <div className="card-body gap-4">
            <h2 className="card-title text-base">Replies received</h2>

            {replies.length === 0 ? (
              <p className="text-base-content/50 text-sm">
                No replies yet. When someone contacts you about a listing, it will appear here.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-sm table">
                  <thead>
                    <tr>
                      <th>Listing</th>
                      <th>Date</th>
                      <th>
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {replies.map((reply) => (
                      <tr key={reply.id}>
                        <td className="max-w-48 truncate">{reply.listingTitle}</td>
                        <td className="text-base-content/60 text-xs">
                          {reply.sentAt ? new Date(reply.sentAt).toLocaleDateString() : "—"}
                        </td>
                        <td>
                          <Link
                            href={`/marketplace/${reply.listingId}`}
                            className="btn btn-ghost btn-xs gap-1"
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            View
                            <ExternalLink className="h-3 w-3" />
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>

        <Link href="/marketplace" className="btn btn-outline btn-sm gap-1.5">
          Browse public marketplace
          <ExternalLink className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
