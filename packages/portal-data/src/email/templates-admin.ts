import { type EmailType, isEmailType } from "../contracts/emails";
import { EMAIL_PREVIEW_METADATA } from "./preview-metadata";
import { REACT_ONLY_TYPES } from "./template-variables";

export interface EmailTemplateSummary {
  id: string;
  name: string;
  description: string;
  category: string;
  /** Rendered in code (not editable in Resend). */
  codeOnly: boolean;
}

/**
 * Preview ids that differ from their `EmailType`. `member_change_notification`
 * is the preview entry for the react-only `member_logistics_notification`.
 */
const PREVIEW_ID_TO_EMAIL_TYPE: Partial<Record<string, EmailType>> = {
  member_change_notification: "member_logistics_notification",
};

function isCodeOnly(id: string): boolean {
  const type: EmailType | undefined = isEmailType(id) ? id : PREVIEW_ID_TO_EMAIL_TYPE[id];
  return type !== undefined && REACT_ONLY_TYPES.has(type);
}

/** The template registry shown in the admin email area (PLA-1265). */
export function listEmailTemplates(): EmailTemplateSummary[] {
  return EMAIL_PREVIEW_METADATA.map((template) => ({
    id: template.id,
    name: template.name,
    description: template.description,
    category: template.category,
    codeOnly: isCodeOnly(template.id),
  }));
}

/**
 * Render-only preview; returns null for an unknown template id. The template
 * components and `react-email` are imported lazily so listing doesn't pull every
 * email component into the bundle.
 */
export async function renderEmailTemplatePreview(id: string): Promise<string | null> {
  const [{ EMAIL_PREVIEW_TEMPLATES }, { render }] = await Promise.all([
    import("./preview-config"),
    import("react-email"),
  ]);
  const template = EMAIL_PREVIEW_TEMPLATES.find((t) => t.id === id);
  if (!template) return null;
  return render(template.getElement());
}

export async function renderCampEmailCmsPreview(orgId: string, id: string) {
  const [{ EMAIL_PREVIEW_TEMPLATES }, { render }, { fetchEmailBaseContent, fetchEmailTemplateDraft }] =
    await Promise.all([import("./preview-config"), import("react-email"), import("./email-content")]);
  const template = EMAIL_PREVIEW_TEMPLATES.find((item) => item.id === id);
  if (!template) return null;
  const [baseContent, draft] = await Promise.all([
    fetchEmailBaseContent("draft", orgId),
    fetchEmailTemplateDraft(template.id),
  ]);
  return {
    html: await render(template.getElement({ baseContent })),
    cmsAvailable: draft !== null,
    storyId: draft?.storyId ?? null,
    templateContent: draft?.content ?? null,
    baseContent,
  };
}
