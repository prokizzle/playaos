import type { SupabaseClient } from "@supabase/supabase-js";

import { logError } from "@/lib/errors/logger";
import type { Database } from "@/types/database";
import type { LetterheadConfig } from "@/types/documents";

import { hasHtmlContent } from "./contract-html";

export interface SectionDocLike {
  readonly id: string;
  readonly html_content: string | null;
  readonly file_path: string | null;
  readonly external_url: string | null;
}

export interface LoadedSections<T extends SectionDocLike> {
  readonly sectionsByDoc: Map<string, { title: string; bodyHtml: string; sortOrder: number }[]>;
  readonly template: LetterheadConfig;
  readonly docsRequiringSections: T[];
  readonly missingSectionDocs: T[];
}

/**
 * Thrown by loadContractSectionsForDocuments when the underlying
 * contract_sections fetch fails (RLS, network, etc.). Callers can detect
 * this via `instanceof` instead of matching error.message strings.
 */
export class ContractSectionsLoadError extends Error {
  constructor(message = "Failed to load contract sections") {
    super(message);
    this.name = "ContractSectionsLoadError";
  }
}

interface LoadContext {
  readonly userId: string;
  readonly actionPrefix: string;
  /**
   * When true, missing-section documents are returned in `missingSectionDocs`
   * instead of throwing. The single-document signing path uses this so it can
   * surface a more specific user-facing error (ValidationError) than the
   * generic "Failed to load contract content" the gate / documents page raise.
   */
  readonly allowMissingSections?: boolean;
}

const DEFAULT_TEMPLATE: LetterheadConfig = {
  campName: "Waffles & House",
  legalEntity: "Waffles & House LLC",
  logoUrl: null,
  addressLines: [],
  footerText: null,
};

export async function loadContractSectionsForDocuments<T extends SectionDocLike>(
  supabase: Pick<SupabaseClient<Database>, "from">,
  documents: readonly T[],
  context: LoadContext,
): Promise<LoadedSections<T>> {
  // Only docs that genuinely depend on contract_sections — file-backed and
  // external-URL docs render fine without it, and we don't want a sections
  // fetch error blocking those.
  const docsRequiringSections = documents.filter((d) => !hasHtmlContent(d) && !d.file_path && !d.external_url);
  const docIds = docsRequiringSections.map((d) => d.id);

  if (docIds.length === 0) {
    return { sectionsByDoc: new Map(), template: DEFAULT_TEMPLATE, docsRequiringSections, missingSectionDocs: [] };
  }

  const [sectionsResult, configResult] = await Promise.all([
    supabase
      .from("contract_sections")
      .select("document_id, title, body_html, sort_order")
      .in("document_id", docIds)
      .order("sort_order", { ascending: true }),
    supabase
      .from("app_config")
      .select("camp_name, legal_entity, logo_path, address_lines, contract_footer_text")
      .eq("id", "default")
      .single(),
  ]);

  if (sectionsResult.error) {
    logError(sectionsResult.error, { action: `${context.actionPrefix}.loadContractSections` });
    throw new ContractSectionsLoadError();
  }
  if (configResult.error) {
    logError(configResult.error, { action: `${context.actionPrefix}.loadContractConfig` });
  }

  // Defend against RLS regressions / data drift: any doc that depends entirely
  // on contract_sections must produce at least one section row, otherwise the
  // gate would render an empty body with a working Sign button.
  const sections = sectionsResult.data ?? [];
  const missingSectionDocs = docsRequiringSections.filter((d) => !sections.some((s) => s.document_id === d.id));
  if (missingSectionDocs.length > 0) {
    logError(new Error("Section-based contract has no readable sections"), {
      action: `${context.actionPrefix}.contractSectionsEmpty`,
      extra: { userId: context.userId, documentIds: missingSectionDocs.map((d) => d.id) },
    });
    if (!context.allowMissingSections) {
      throw new Error("Failed to load contract content");
    }
  }

  const sectionsByDoc = new Map<string, { title: string; bodyHtml: string; sortOrder: number }[]>();
  for (const s of sections) {
    const list = sectionsByDoc.get(s.document_id) ?? [];
    list.push({ title: s.title, bodyHtml: s.body_html, sortOrder: s.sort_order });
    sectionsByDoc.set(s.document_id, list);
  }

  const template: LetterheadConfig = {
    campName: configResult.data?.camp_name ?? DEFAULT_TEMPLATE.campName,
    legalEntity: configResult.data?.legal_entity ?? DEFAULT_TEMPLATE.legalEntity,
    logoUrl: configResult.data?.logo_path ?? null,
    addressLines: configResult.data?.address_lines ?? [],
    footerText: configResult.data?.contract_footer_text ?? null,
  };

  return { sectionsByDoc, template, docsRequiringSections, missingSectionDocs };
}
