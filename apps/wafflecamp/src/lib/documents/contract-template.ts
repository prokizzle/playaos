import { sanitizeContractHtml } from "@/lib/documents/contract-html";
import type { ContractSection, LetterheadConfig } from "@/types/documents";

export interface RenderContractInput {
  readonly template: LetterheadConfig;
  readonly documentName: string;
  readonly sections: readonly ContractSection[];
}

export function renderContractHtml(input: RenderContractInput): string {
  const { template, documentName, sections } = input;
  const sorted = [...sections].sort((a, b) => a.sortOrder - b.sortOrder);

  const logoHtml = template.logoUrl
    ? `<img src="${escapeAttr(template.logoUrl)}" alt="${escapeHtml(template.campName)} logo" style="max-height:60px;max-width:200px;margin-bottom:8px;" />`
    : "";

  const addressHtml = template.addressLines.map((line) => escapeHtml(line)).join("<br />");

  const sectionsHtml = sorted
    .map(
      (section) => `
      <div style="margin-bottom:24px;">
        <h2 style="font-size:18px;font-weight:700;color:#1a1a1a;margin:0 0 12px 0;padding-bottom:8px;border-bottom:1px solid #e5e5e5;">
          ${escapeHtml(section.title)}
        </h2>
        <div style="font-size:14px;line-height:1.7;color:#333;">
          ${sanitizeContractHtml(section.bodyHtml)}
        </div>
      </div>`,
    )
    .join("\n");

  const footerHtml = template.footerText
    ? `<div class="contract-footer" style="margin-top:32px;padding-top:16px;border-top:1px solid #ccc;font-size:12px;color:#666;text-align:center;">${escapeHtml(template.footerText)}</div>`
    : "";

  return `<div style="max-width:800px;margin:0 auto;font-family:system-ui,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;color:#333;line-height:1.6;padding:32px;">
  <div style="margin-bottom:24px;padding-bottom:16px;border-bottom:2px solid #333;">
    ${logoHtml}
    <div style="font-size:20px;font-weight:700;color:#1a1a1a;">${escapeHtml(template.campName)}</div>
    <div style="font-size:13px;color:#555;">${escapeHtml(template.legalEntity)}</div>
    ${addressHtml ? `<div style="font-size:12px;color:#777;margin-top:4px;">${addressHtml}</div>` : ""}
  </div>
  <h1 style="font-size:24px;font-weight:700;color:#1a1a1a;margin:0 0 24px 0;text-align:center;">
    ${escapeHtml(documentName)}
  </h1>
  ${sectionsHtml}
  <div class="signature-section" style="margin-top:40px;padding-top:24px;border-top:2px solid #333;">
    <div style="margin-bottom:20px;">
      <div style="font-size:13px;color:#555;margin-bottom:4px;">Signature:</div>
      <div style="border-bottom:1px solid #333;width:300px;height:40px;"></div>
    </div>
    <div style="margin-bottom:20px;">
      <div style="font-size:13px;color:#555;margin-bottom:4px;">Legal Name:</div>
      <div style="border-bottom:1px solid #333;width:300px;height:24px;"></div>
    </div>
    <div>
      <div style="font-size:13px;color:#555;margin-bottom:4px;">Date:</div>
      <div style="border-bottom:1px solid #333;width:200px;height:24px;"></div>
    </div>
  </div>
  ${footerHtml}
</div>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeAttr(text: string): string {
  return escapeHtml(text);
}
