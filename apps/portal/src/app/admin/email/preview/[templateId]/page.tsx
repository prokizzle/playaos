import type { JSX } from "react";

import { notFound } from "next/navigation";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { EMAIL_PREVIEW_METADATA } from "@playa-os/portal-data/email/preview-metadata";
import { TEMPLATE_VARIABLE_MAP } from "@playa-os/portal-data/email/template-variables";

import { getEmailCmsPreview } from "../../actions";
import { PreviewClient } from "./preview-client";

interface Props {
  params: Promise<{ templateId: string }>;
}

export default async function EmailPreviewPage({ params }: Props): Promise<JSX.Element> {
  await requireAdminContext();

  const { templateId } = await params;

  const meta = EMAIL_PREVIEW_METADATA.find((t) => t.id === templateId);
  if (!meta) notFound();

  const preview = await getEmailCmsPreview(meta.id);
  if (!preview) notFound();

  const variables = TEMPLATE_VARIABLE_MAP[meta.id as keyof typeof TEMPLATE_VARIABLE_MAP] ?? [];

  return <PreviewClient templateId={meta.id} meta={meta} preview={preview} variables={variables} />;
}
