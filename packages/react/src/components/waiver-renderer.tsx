import type { WaiverContent } from "@playaos/api-client";

interface WaiverRendererProps {
  content: WaiverContent;
}

/**
 * Renders a waiver's title and sections in a scrollable container.
 * Designed to be embeddable — no external component dependencies.
 */
export function WaiverRenderer({ content }: WaiverRendererProps) {
  return (
    <div className="playaos-wr">
      <h1 className="playaos-wr__title">{content.title}</h1>
      {content.orgFields?.campName && <p className="playaos-wr__camp-name">{content.orgFields.campName}</p>}
      {content.effectiveDate && (
        <p className="playaos-wr__effective-date">Effective: {new Date(content.effectiveDate).toLocaleDateString()}</p>
      )}
      {content.sections.map((section) => (
        <div key={section.id} className="playaos-wr__section">
          <h3 className="playaos-wr__section-heading">
            {section.heading}
            {section.required && <span className="playaos-wr__required">*</span>}
          </h3>
          <p className="playaos-wr__section-body">{section.body}</p>
        </div>
      ))}
    </div>
  );
}
