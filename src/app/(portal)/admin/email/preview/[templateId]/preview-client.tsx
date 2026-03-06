"use client";

import { useState } from "react";

import Link from "next/link";

import type { EmailPreviewId } from "@/lib/email/preview-metadata";
import type { EmailTemplateContent } from "@/lib/sanity/email-content";

import type { CmsPreviewResult } from "../../actions";

interface VariableInfo {
  key: string;
  type: string;
  description: string;
  formatting?: string;
}

interface TemplateMeta {
  id: string;
  name: string;
  description: string;
  category: string;
}

interface PreviewClientProps {
  templateId: EmailPreviewId;
  meta: TemplateMeta;
  preview: CmsPreviewResult;
  variables: VariableInfo[];
}

export function PreviewClient({ templateId, meta, preview, variables }: PreviewClientProps) {
  const [showCmsPanel, setShowCmsPanel] = useState(false);

  return (
    <div className="container py-6">
      {/* Header */}
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <div className="mb-2 flex items-center gap-2">
            <Link href="/admin/email/templates" className="btn btn-ghost btn-sm">
              &larr; All Templates
            </Link>
            <span className="badge badge-ghost">{meta.category}</span>
            {preview.cmsAvailable ? (
              <span className="badge badge-success badge-sm">CMS Connected</span>
            ) : (
              <span className="badge badge-warning badge-sm">Hardcoded</span>
            )}
          </div>
          <h1 className="font-bold text-2xl">{meta.name}</h1>
          <p className="text-base-content/70">{meta.description}</p>
        </div>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setShowCmsPanel(!showCmsPanel)}>
          {showCmsPanel ? "Hide" : "Show"} CMS Fields
        </button>
      </div>

      <div className={`grid gap-6 ${showCmsPanel ? "lg:grid-cols-3" : "lg:grid-cols-1"}`}>
        {/* Preview iframe */}
        <div className={showCmsPanel ? "lg:col-span-2" : ""}>
          <div className="rounded-lg border border-base-200 bg-base-100">
            <div className="border-base-200 border-b bg-base-100 px-4 py-2">
              <div className="font-medium text-sm">Email Preview</div>
            </div>
            <div className="bg-base-200/30" style={{ minHeight: "70vh" }}>
              <iframe
                title={`Preview: ${meta.name}`}
                srcDoc={preview.html}
                className="h-full min-h-[70vh] w-full border-0"
                sandbox="allow-same-origin"
                style={{ minHeight: "70vh" }}
              />
            </div>
          </div>
        </div>

        {/* CMS sidebar */}
        {showCmsPanel && (
          <div className="space-y-4">
            {/* CMS Template Content */}
            {preview.templateContent ? (
              <CmsFieldsPanel content={preview.templateContent} />
            ) : (
              <div className="rounded-lg border border-base-200 p-4">
                <h3 className="mb-2 font-semibold text-sm">CMS Content</h3>
                <p className="text-base-content/50 text-sm">
                  No Sanity document found for this template. Create it in Sanity Studio, or the template will use
                  hardcoded content.
                </p>
              </div>
            )}

            {/* Variables reference */}
            {variables.length > 0 && (
              <div className="rounded-lg border border-base-200 p-4">
                <h3 className="mb-2 font-semibold text-sm">Template Variables</h3>
                <div className="space-y-2">
                  {variables.map((v) => (
                    <div key={v.key} className="text-sm">
                      <code className="rounded bg-base-200 px-1 py-0.5 text-xs">{`{{${v.key}}}`}</code>
                      <p className="mt-0.5 text-base-content/60 text-xs">{v.description}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Sanity */}
            <div className="rounded-lg border border-base-200 p-4">
              <h3 className="mb-2 font-semibold text-sm">Sanity</h3>
              <p className="text-base-content/60 text-xs">
                Template ID: <code className="rounded bg-base-200 px-1">{templateId}</code>
              </p>
              <p className="mt-1 text-base-content/50 text-xs">
                Edit email templates in Sanity Studio (emailTemplate documents with matching templateId).
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function CmsFieldsPanel({ content }: { content: EmailTemplateContent }) {
  const fields = [
    { label: "Subject", value: content.subject },
    { label: "Preview Text", value: content.previewText },
    { label: "Heading", value: content.heading },
    { label: "Body", value: content.body, multiline: true },
    { label: "CTA Text", value: content.ctaText },
    { label: "CTA URL", value: content.ctaUrl },
    { label: "Sign Off", value: content.signOff },
    { label: "Sign Off Name", value: content.signOffName },
  ];

  return (
    <div className="rounded-lg border border-base-200 p-4">
      <h3 className="mb-3 font-semibold text-sm">CMS Content (Draft)</h3>
      <div className="space-y-3">
        {fields.map((f) =>
          f.value ? (
            <div key={f.label}>
              <div className="font-medium text-base-content/60 text-xs">{f.label}</div>
              {f.multiline ? (
                <pre className="mt-0.5 max-h-40 overflow-auto whitespace-pre-wrap text-xs">{f.value}</pre>
              ) : (
                <div className="mt-0.5 truncate text-sm">{f.value}</div>
              )}
            </div>
          ) : null,
        )}
      </div>
    </div>
  );
}
