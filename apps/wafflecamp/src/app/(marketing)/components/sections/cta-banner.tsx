import Image from "next/image";
import Link from "next/link";

import type { CtaBannerSection } from "@/lib/sanity/types";

interface CtaBannerProps {
  section: CtaBannerSection;
  backgroundImage?: string;
  accentImage?: string;
  accentImageAlt?: string;
}

export function CtaBanner({ section, backgroundImage, accentImage, accentImageAlt }: CtaBannerProps) {
  return (
    <section className="relative overflow-hidden bg-secondary px-6 py-20 text-secondary-content md:py-28">
      {backgroundImage && (
        <>
          <Image src={backgroundImage} alt="" fill className="object-cover opacity-20" sizes="100vw" />
          <div className="absolute inset-0 bg-secondary/80" />
        </>
      )}

      <div className="relative z-10 mx-auto max-w-5xl">
        <div className={`${accentImage ? "grid items-center gap-12 md:grid-cols-[1fr_auto]" : "text-center"}`}>
          <div className={accentImage ? "" : "mx-auto max-w-3xl"}>
            <h2 className="marketing-fade-up mb-4 font-black text-3xl tracking-tight md:text-5xl">{section.heading}</h2>
            {section.body && (
              <p className="marketing-fade-up marketing-delay-1 mb-8 max-w-xl text-lg text-secondary-content/80 leading-relaxed">
                {section.body}
              </p>
            )}
            <Link
              href={section.ctaLink}
              className="marketing-fade-up marketing-delay-2 inline-block bg-primary px-10 py-4 font-bold text-lg text-primary-content transition-all duration-200 hover:translate-y-[-2px] hover:shadow-[0_4px_0_0_rgba(255,252,82,0.4)]"
            >
              {section.ctaText}
            </Link>
          </div>

          {accentImage && (
            <div className="marketing-scale-in hidden md:block">
              <Image src={accentImage} alt={accentImageAlt ?? ""} width={200} height={200} className="h-auto w-48" />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
