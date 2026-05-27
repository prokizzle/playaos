import type { JSX } from "react";

import type { WaiverContent } from "@playa-os/portal-data/waivers/types";

interface WaiverRendererProps {
  content: WaiverContent;
  className?: string;
}

export function WaiverRenderer({ content, className }: WaiverRendererProps): JSX.Element {
  return (
    <article className={className}>
      <h1 className="mb-6 text-center font-bold text-2xl">{content.title}</h1>

      {content.effectiveDate && !Number.isNaN(new Date(content.effectiveDate).getTime()) && (
        <p className="mb-6 text-center text-base-content/60 text-sm">
          Effective: {new Date(content.effectiveDate).toLocaleDateString("en-US", { dateStyle: "long" })}
        </p>
      )}

      <div className="space-y-6">
        {content.sections.map((section, index) => (
          <section key={section.id}>
            <h2 className="mb-2 font-semibold text-lg">
              {index + 1}. {section.heading}
            </h2>
            <div className="whitespace-pre-wrap text-base-content/80 text-sm leading-relaxed">{section.body}</div>
          </section>
        ))}
      </div>

      {content.orgFields?.campName && (
        <p className="mt-8 text-center text-base-content/40 text-xs">
          {content.orgFields.campName}
          {content.orgFields.eventYear ? ` ${content.orgFields.eventYear}` : ""}
        </p>
      )}
    </article>
  );
}
