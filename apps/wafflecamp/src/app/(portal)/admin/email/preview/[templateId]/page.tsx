import { notFound } from "next/navigation";

import { EMAIL_PREVIEW_METADATA } from "@/lib/email/preview-metadata";
import { TEMPLATE_VARIABLE_MAP } from "@/lib/email/template-variables";

import { getEmailCmsPreview } from "../../actions";
import { PreviewClient } from "./preview-client";

interface Props {
  params: Promise<{ templateId: string }>;
}

export default async function EmailPreviewPage({ params }: Props) {
  const { templateId } = await params;

  const meta = EMAIL_PREVIEW_METADATA.find((t) => t.id === templateId);
  if (!meta) notFound();

  const preview = await getEmailCmsPreview(meta.id);
  if (!preview) notFound();

  const variables = TEMPLATE_VARIABLE_MAP[meta.id as keyof typeof TEMPLATE_VARIABLE_MAP] ?? [];

  return <PreviewClient templateId={meta.id} meta={meta} preview={preview} variables={variables} />;
}
