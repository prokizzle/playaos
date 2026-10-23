import Image from "next/image";

import { urlFor } from "@/lib/sanity/image";
import type { ImageGallerySection as ImageGallerySectionType } from "@/lib/sanity/types";

interface ImageGallerySectionProps {
  section: ImageGallerySectionType;
}

export function ImageGallerySection({ section }: ImageGallerySectionProps) {
  return (
    <section className="bg-base-200 px-6 py-20 md:py-32">
      <div className="mx-auto max-w-7xl">
        {section.heading && (
          <h2 className="marketing-fade-up mb-16 text-center font-black text-4xl tracking-tight md:text-5xl">
            {section.heading}
          </h2>
        )}
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {section.images.map((item) => (
            <div key={item._key} className="group relative aspect-square cursor-pointer overflow-hidden">
              <Image
                src={urlFor(item.image).width(600).height(600).quality(80).url()}
                alt={item.caption ?? ""}
                fill
                className="object-cover transition-transform duration-300 group-hover:scale-105"
                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
              />
              <div className="absolute inset-0 bg-black/0 transition-colors duration-300 group-hover:bg-black/40" />
              {item.caption && (
                <div className="absolute inset-x-0 bottom-0 translate-y-full p-4 transition-transform duration-300 group-hover:translate-y-0">
                  <p className="font-medium text-sm text-white">{item.caption}</p>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
