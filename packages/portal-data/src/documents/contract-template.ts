import { renderLetterheadHtml } from "@prokizzle/signable";

import type { ContractSection, LetterheadConfig } from "./contract-template-types";

export interface RenderContractInput {
  readonly template: LetterheadConfig;
  readonly documentName: string;
  readonly sections: readonly ContractSection[];
}

/** Letterhead contract HTML, rendered by @prokizzle/signable (ADR-140). */
export function renderContractHtml(input: RenderContractInput): string {
  const { template, documentName, sections } = input;
  return renderLetterheadHtml({
    letterhead: {
      name: template.campName,
      legalEntity: template.legalEntity,
      logoUrl: template.logoUrl,
      addressLines: template.addressLines,
      footerText: template.footerText,
    },
    documentName,
    sections: sections.map((section) => ({
      title: section.title,
      bodyHtml: section.bodyHtml,
      sortOrder: section.sortOrder,
    })),
  });
}
