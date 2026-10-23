import Image from "next/image";
import Link from "next/link";

import { urlFor } from "@/lib/sanity/image";
import type { HeroSection } from "@/lib/sanity/types";

interface HeroProps {
  section: HeroSection;
  backgroundImage?: string;
  overlayImage?: string;
  overlayAlt?: string;
}

export function Hero({ section, backgroundImage, overlayImage, overlayAlt }: HeroProps) {
  const bgSrc = section.image ? urlFor(section.image).width(1920).quality(85).url() : backgroundImage;

  return (
    <section className="relative flex min-h-screen items-center justify-center overflow-hidden bg-neutral text-neutral-content">
      {bgSrc && <Image src={bgSrc} alt="" fill className="object-cover" priority sizes="100vw" />}
      <div className="absolute inset-0 bg-black/60" />

      <div className="relative z-10 mx-auto max-w-5xl px-6 py-32 text-center">
        {overlayImage && (
          <div className="marketing-scale-in mx-auto mb-8 w-40 md:w-56">
            <Image src={overlayImage} alt={overlayAlt ?? ""} width={224} height={224} className="h-auto w-full" />
          </div>
        )}
        <h1 className="marketing-fade-up mb-6 font-black text-5xl leading-tight tracking-tight md:text-7xl lg:text-8xl">
          {section.heading}
        </h1>
        {section.subheading && (
          <p className="marketing-fade-up marketing-delay-1 mx-auto mb-10 max-w-2xl text-lg text-neutral-content/80 leading-relaxed md:text-xl">
            {section.subheading}
          </p>
        )}
        {section.ctaText && section.ctaLink && (
          <Link
            href={section.ctaLink}
            className="marketing-fade-up marketing-delay-2 inline-block bg-primary px-10 py-4 font-bold text-lg text-primary-content transition-all duration-200 hover:translate-y-[-2px] hover:shadow-[0_4px_0_0_rgba(0,0,0,1)]"
          >
            {section.ctaText}
          </Link>
        )}
      </div>
    </section>
  );
}
