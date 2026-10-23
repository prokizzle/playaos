import { CalendarIcon, CogIcon, DocumentTextIcon, ImageIcon } from "@sanity/icons";
import type { StructureBuilder } from "sanity/structure";

/**
 * Desk structure tuned for editors: task order, plain-language labels, no jargon.
 */
export function deskStructure(S: StructureBuilder) {
  return S.list()
    .title("Website")
    .items([
      S.documentTypeListItem("marketingPage").title("Pages").icon(DocumentTextIcon),
      S.documentTypeListItem("event").title("Events").icon(CalendarIcon),
      S.documentTypeListItem("galleryImage").title("Gallery photos").icon(ImageIcon),
      S.divider(),
      S.listItem()
        .title("Site-wide settings")
        .icon(CogIcon)
        .child(S.document().schemaType("siteSettings").documentId("siteSettings")),
    ]);
}
