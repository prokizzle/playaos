import { sanitizeContractHtml } from "@playa-os/portal-data/documents/contract-html";
import { interpolateWaiverContent, type WaiverVars } from "@playa-os/portal-data/waivers/interpolate";
import type { WaiverContent } from "@playa-os/portal-data/waivers/types";

interface WaiverRendererProps {
  content: WaiverContent;
  /** Real values for {{campName}}/{{eventYear}} placeholders. Omit to render raw. */
  vars?: WaiverVars;
  className?: string;
}

export function WaiverRenderer({ content, vars, className }: WaiverRendererProps) {
  const doc = vars ? interpolateWaiverContent(content, vars) : content;

  return (
    <article className={className}>
      <h1 className="mb-6 text-center font-bold text-2xl">{doc.title}</h1>

      {doc.effectiveDate && !Number.isNaN(new Date(doc.effectiveDate).getTime()) && (
        <p className="mb-6 text-center text-base-content/60 text-sm">
          Effective: {new Date(doc.effectiveDate).toLocaleDateString("en-US", { dateStyle: "long" })}
        </p>
      )}

      <div className="space-y-6">
        {doc.sections.map((section, index) => (
          <section key={section.id}>
            <h2 className="mb-2 font-semibold text-lg">
              {index + 1}. {section.heading}
            </h2>
            {section.format === "html" ? (
              <div
                className="text-base-content/80 text-sm leading-relaxed"
                // biome-ignore lint/security/noDangerouslySetInnerHtml: contract sanitizer removes scripts, event handlers, and unsafe links.
                dangerouslySetInnerHTML={{ __html: sanitizeContractHtml(section.body) }}
              />
            ) : (
              <div className="whitespace-pre-wrap text-base-content/80 text-sm leading-relaxed">{section.body}</div>
            )}
          </section>
        ))}
      </div>

      {doc.orgFields?.campName && (
        <p className="mt-8 text-center text-base-content/40 text-xs">
          {doc.orgFields.campName}
          {doc.orgFields.eventYear ? ` ${doc.orgFields.eventYear}` : ""}
        </p>
      )}
    </article>
  );
}
