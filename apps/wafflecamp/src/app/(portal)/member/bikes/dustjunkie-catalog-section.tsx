import Image from "next/image";

import { Bike, Tag } from "lucide-react";

import { bikeImageSrc } from "@/lib/dustjunkie/bike-image";
import type { BikeCatalogItem } from "@/lib/dustjunkie/bikes";
import { titleCase } from "@/lib/dustjunkie/format";

import { type BookBikeActions, BookBikeButton } from "./book-bike-button";
import { WaiverContentProvider } from "./waiver-content-context";

interface DustjunkieCatalogSectionProps {
  catalog: BikeCatalogItem[];
  /** The member's profile name, forwarded to the booking modal. */
  member: { firstName: string | null; lastName: string | null };
  actions: BookBikeActions;
  /** DustJunkie waiver text + checkboxes, threaded from the server to the modal. */
  waiverText: string;
  waiverCheckboxes: readonly string[];
  loadError?: boolean;
}

export function DustjunkieCatalogSection({
  catalog,
  member,
  actions,
  waiverText,
  waiverCheckboxes,
  loadError = false,
}: DustjunkieCatalogSectionProps) {
  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body border-base-300 border-b">
        <div className="flex flex-wrap items-center gap-2">
          <Tag className="h-5 w-5 text-primary" />
          <h2 className="font-semibold text-lg">Bike Options</h2>
          <span className="badge badge-neutral badge-sm">{catalog.length}</span>
        </div>
        <p className="text-base-content/60 text-sm">
          Pick a bike to request — DustJunkie confirms availability, then collects your rental + refundable deposit.
        </p>
      </div>

      <div className="card-body">
        {loadError ? (
          <div role="alert" className="alert alert-warning text-sm">
            Couldn't load the DustJunkie bike catalog — try refreshing.
          </div>
        ) : catalog.length === 0 ? (
          <p className="text-base-content/60 text-sm">No bookable bikes found.</p>
        ) : (
          <WaiverContentProvider text={waiverText} checkboxes={waiverCheckboxes}>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {catalog.map((item) => {
                const image = bikeImageSrc(item.bikeType, item.model);
                return (
                  <div
                    key={item.model}
                    className="flex flex-col overflow-hidden rounded-box border border-base-300 bg-base-100"
                  >
                    <figure className="relative aspect-[4/3] bg-base-200">
                      {image ? (
                        // Self-hosted under /public/bikes; fill + sizes for responsive, optimized loading.
                        <Image
                          src={image}
                          alt={item.model}
                          fill
                          sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                          className="object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-base-content/30">
                          <Bike className="h-12 w-12" />
                        </div>
                      )}
                    </figure>
                    <div className="flex flex-1 flex-col gap-2 p-4">
                      <div>
                        <div className="font-medium leading-tight">{item.model}</div>
                        <div className="text-base-content/50 text-xs">{titleCase(item.bikeType)}</div>
                      </div>
                      <div className="flex items-baseline justify-between">
                        <span className="font-bold text-lg">${item.price.toFixed(2)}</span>
                        <span className="text-base-content/60 text-xs">+ ${item.deposit.toFixed(2)} deposit</span>
                      </div>
                      <div className="text-base-content/50 text-xs">
                        {item.ready > 0 ? (
                          <span className="text-success">Available</span>
                        ) : (
                          <span className="text-error">Sold out</span>
                        )}
                      </div>
                      <BookBikeButton
                        item={item}
                        member={member}
                        actions={actions}
                        className="btn btn-primary btn-sm mt-auto w-full"
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </WaiverContentProvider>
        )}
      </div>
    </div>
  );
}
