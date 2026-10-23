import Image from "next/image";

import type { Metadata } from "next";

import { urlFor } from "@/lib/sanity/image";
import { sanityFetch } from "@/lib/sanity/live";
import { GALLERY_QUERY } from "@/lib/sanity/queries";
import type { GalleryImage } from "@/lib/sanity/types";

export const metadata: Metadata = {
  title: "Gallery | Waffles & House",
  description: "Photos from Waffles & House at Burning Man.",
};

export default async function GalleryPage() {
  const { data: images } = await sanityFetch({ query: GALLERY_QUERY });
  const galleryImages = images as GalleryImage[] | null;

  return (
    <div>
      <div className="relative flex min-h-[50vh] items-center justify-center overflow-hidden bg-neutral text-neutral-content">
        <div className="absolute inset-0 bg-black" />
        <div className="marketing-scale-in relative z-10 opacity-20">
          <Image
            src="/images/marketing/waffle-mandala.png"
            alt=""
            width={400}
            height={400}
            className="h-auto w-80 md:w-96"
          />
        </div>
        <div className="absolute z-20 text-center">
          <h1 className="marketing-fade-up font-black text-5xl tracking-tight md:text-7xl">Gallery</h1>
          <p className="marketing-fade-up marketing-delay-1 mt-4 text-lg text-neutral-content/60">
            Memories from the playa
          </p>
        </div>
      </div>

      <div className="px-6 py-20 md:py-32">
        <div className="mx-auto max-w-7xl">
          {galleryImages && galleryImages.length > 0 ? (
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {galleryImages.map((item) => (
                <div key={item._id} className="group relative aspect-square cursor-pointer overflow-hidden">
                  <Image
                    src={urlFor(item.image).width(600).height(600).quality(80).url()}
                    alt={item.caption ?? "Waffles & House gallery photo"}
                    fill
                    className="object-cover transition-transform duration-300 group-hover:scale-105"
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                  />
                  <div className="absolute inset-0 bg-black/0 transition-colors duration-300 group-hover:bg-black/40" />
                  {(item.caption || item.year) && (
                    <div className="absolute inset-x-0 bottom-0 translate-y-full p-4 transition-transform duration-300 group-hover:translate-y-0">
                      {item.caption && <p className="font-medium text-sm text-white">{item.caption}</p>}
                      {item.year && <p className="text-white/60 text-xs">{item.year}</p>}
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="py-20 text-center">
              <Image
                src="/images/marketing/waffle-mandala.png"
                alt=""
                width={200}
                height={200}
                className="mx-auto mb-6 h-auto w-32 opacity-20"
              />
              <p className="text-base-content/50 text-lg">Gallery photos coming soon.</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
