import type { WaiverVars } from "@playa-os/portal-data/waivers/interpolate";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";
import { DocumentRenderer } from "@prokizzle/signable/react";

interface WaiverRendererProps {
  content: WaiverContent;
  /** Real values for {{campName}}/{{eventYear}} placeholders. Omit to render raw. */
  vars?: WaiverVars;
  className?: string;
}

/** @prokizzle/signable's DocumentRenderer (ADR-140) with PlayaOS styling and the camp footer. */
export function WaiverRenderer({ content, vars, className }: WaiverRendererProps) {
  return (
    <div className={className}>
      <DocumentRenderer
        document={content}
        values={vars ? { campName: vars.campName, eventYear: vars.eventYear } : undefined}
        classNames={{
          title: "mb-6 text-center font-bold text-2xl",
          effectiveDate: "mb-6 text-center text-base-content/60 text-sm",
          sections: "space-y-6",
          heading: "mb-2 font-semibold text-lg",
          body: "text-base-content/80 text-sm leading-relaxed",
        }}
      />
      {content.orgFields?.campName && (
        <p className="mt-8 text-center text-base-content/40 text-xs">
          {content.orgFields.campName}
          {content.orgFields.eventYear ? ` ${content.orgFields.eventYear}` : ""}
        </p>
      )}
    </div>
  );
}
