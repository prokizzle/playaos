/** UTF-8 BOM so Excel and Google Sheets detect encoding when opening CSV downloads. */
export const CSV_UTF8_BOM = "\uFEFF";

export function withCsvUtf8Bom(content: string): string {
  return content.startsWith(CSV_UTF8_BOM) ? content : `${CSV_UTF8_BOM}${content}`;
}
