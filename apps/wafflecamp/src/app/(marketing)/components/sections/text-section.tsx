import Image from "next/image";

import { PortableText, type PortableTextBlock, type PortableTextComponents } from "@portabletext/react";

import type { TextSection } from "@/lib/sanity/types";

const portableTextComponents: PortableTextComponents = {
  block: {
    h3: ({ children }) => <h3 className="mt-8 font-bold text-xl">{children}</h3>,
    normal: ({ children }) => <p className="max-w-prose text-base-content/80 text-lg leading-relaxed">{children}</p>,
  },
  marks: {
    strong: ({ children }) => <strong className="font-bold">{children}</strong>,
    em: ({ children }) => <em className="italic">{children}</em>,
    link: ({ children, value }) => (
      <a
        href={value?.href}
        target={value?.href?.startsWith("http") ? "_blank" : undefined}
        rel={value?.href?.startsWith("http") ? "noopener noreferrer" : undefined}
        className="text-primary underline underline-offset-2 hover:text-primary/80"
      >
        {children}
      </a>
    ),
  },
};

interface TextSectionProps {
  section: TextSection;
  accentImage?: string;
  accentImageAlt?: string;
}

export function TextSectionBlock({ section, accentImage, accentImageAlt }: TextSectionProps) {
  return (
    <section className="px-6 py-20 md:py-32">
      <div className="mx-auto max-w-6xl">
        <div className={`${accentImage ? "grid items-center gap-12 md:grid-cols-2" : ""}`}>
          <div>
            {section.heading && (
              <h2 className="marketing-fade-up mb-8 font-black text-3xl tracking-tight md:text-4xl">
                <span className="border-primary border-b-4 pb-1">{section.heading}</span>
              </h2>
            )}
            {section.body && (
              <div className="marketing-fade-up marketing-delay-1 space-y-6">
                <PortableText value={section.body as PortableTextBlock[]} components={portableTextComponents} />
              </div>
            )}
          </div>

          {accentImage && (
            <div className="marketing-scale-in marketing-delay-2 flex justify-center">
              <Image
                src={accentImage}
                alt={accentImageAlt ?? ""}
                width={400}
                height={400}
                className="h-auto max-w-full"
              />
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
