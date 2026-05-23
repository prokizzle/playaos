"use client";

import type { JSX } from "react";
import { useEffect, useState } from "react";

import Link from "next/link";

import { isEmailType } from "@playa-os/portal-data/contracts/emails";
import type { EmailPreviewId } from "@playa-os/portal-data/email/preview-metadata";
import { EMAIL_PREVIEW_METADATA } from "@playa-os/portal-data/email/preview-metadata";
import { REACT_ONLY_TYPES } from "@playa-os/portal-data/email/template-variables";
import { SectionCard } from "@playa-os/portal-ui/ui/section-card";

import { getEmailPreviewHtml, syncEmailTemplates } from "../actions";

const CATEGORIES = [...new Set(EMAIL_PREVIEW_METADATA.map((t) => t.category))];

function isReactOnlyTemplate(templateId: EmailPreviewId): boolean {
  return isEmailType(templateId) && REACT_ONLY_TYPES.has(templateId);
}

export function EmailTemplatesPage(): JSX.Element {
  const [selectedTemplate, setSelectedTemplate] = useState<EmailPreviewId | null>(null);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);

  const filteredTemplates = selectedCategory
    ? EMAIL_PREVIEW_METADATA.filter((t) => t.category === selectedCategory)
    : EMAIL_PREVIEW_METADATA;

  const currentTemplate = EMAIL_PREVIEW_METADATA.find((t) => t.id === selectedTemplate);

  async function handleSync() {
    setSyncing(true);
    setSyncResult(null);
    try {
      const result = await syncEmailTemplates();
      if (result.success) {
        const created = result.data.filter((r) => r.action === "created").length;
        const updated = result.data.filter((r) => r.action === "updated").length;
        setSyncResult(`Synced: ${created} created, ${updated} updated`);
      } else {
        setSyncResult(`Error: ${result.error}`);
      }
    } catch (err) {
      setSyncResult(`Error: ${err instanceof Error ? err.message : "Sync failed unexpectedly"}`);
    } finally {
      setSyncing(false);
    }
  }

  useEffect(() => {
    if (!selectedTemplate) {
      setPreviewHtml(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();

    async function loadPreview(templateId: EmailPreviewId) {
      setLoading(true);
      setPreviewHtml(null);
      try {
        const html = await getEmailPreviewHtml(templateId);
        if (!controller.signal.aborted) {
          setPreviewHtml(html ?? "");
        }
      } catch {
        if (!controller.signal.aborted) {
          setPreviewHtml(null);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    void loadPreview(selectedTemplate);

    return () => controller.abort();
  }, [selectedTemplate]);

  return (
    <div className="container py-6">
      <div className="mb-6 flex items-start justify-between gap-4">
        <div>
          <h1 className="font-bold text-2xl">Email Templates</h1>
          <p className="text-base-content/70">Preview rendered email templates as they would appear when sent</p>
        </div>
        <button type="button" onClick={handleSync} disabled={syncing} className="btn btn-outline btn-sm">
          {syncing ? <span className="loading loading-spinner loading-xs" /> : null}
          Sync to Resend
        </button>
      </div>

      {syncResult && (
        <div className={`alert mb-6 ${syncResult.startsWith("Error") ? "alert-error" : "alert-info"}`}>
          <span>{syncResult}</span>
          <button type="button" onClick={() => setSyncResult(null)} className="btn btn-ghost btn-xs">
            Dismiss
          </button>
        </div>
      )}

      <div className="mb-6 flex flex-wrap gap-2">
        <button
          type="button"
          className={`btn btn-sm ${!selectedCategory ? "btn-primary" : "btn-outline"}`}
          onClick={() => setSelectedCategory(null)}
        >
          All ({EMAIL_PREVIEW_METADATA.length})
        </button>
        {CATEGORIES.map((category) => {
          const count = EMAIL_PREVIEW_METADATA.filter((t) => t.category === category).length;
          return (
            <button
              key={category}
              type="button"
              className={`btn btn-sm ${selectedCategory === category ? "btn-primary" : "btn-outline"}`}
              onClick={() => setSelectedCategory(category)}
            >
              {category} ({count})
            </button>
          );
        })}
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <SectionCard title="Templates" noPadding>
          <div className="divide-y divide-base-200">
            {filteredTemplates.map((template) => (
              <div
                key={template.id}
                className={`flex items-start justify-between gap-2 p-4 transition hover:bg-base-200 ${
                  selectedTemplate === template.id ? "bg-base-200" : ""
                }`}
              >
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
                  aria-pressed={selectedTemplate === template.id}
                  onClick={() => setSelectedTemplate(template.id)}
                >
                  <div className="min-w-0">
                    <div className="font-medium">{template.name}</div>
                    <div className="text-base-content/60 text-sm">{template.description}</div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <span className="badge badge-ghost badge-sm">{template.category}</span>
                    {isReactOnlyTemplate(template.id) ? (
                      <span className="badge badge-warning badge-sm">Code-only</span>
                    ) : (
                      <span className="badge badge-success badge-sm">Resend-managed</span>
                    )}
                  </div>
                </button>
                <div className="shrink-0">
                  <Link href={`/admin/email/preview/${template.id}`} className="text-primary text-xs hover:underline">
                    CMS Preview &rarr;
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        <div className="space-y-2">
          <h2 className="font-semibold text-lg">Preview</h2>
          {currentTemplate ? (
            <SectionCard
              noPadding
              actions={
                !isReactOnlyTemplate(currentTemplate.id) ? (
                  <a
                    href="https://resend.com/templates"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost btn-xs text-primary"
                  >
                    Edit in Resend &rarr;
                  </a>
                ) : undefined
              }
              title={currentTemplate.name}
            >
              <div className="px-4 pb-1 text-base-content/60 text-sm">{currentTemplate.description}</div>
              <div className="relative min-h-[70vh] bg-base-200/30">
                {loading ? (
                  <div className="flex h-64 items-center justify-center">
                    <span className="loading loading-spinner loading-lg text-primary" />
                  </div>
                ) : previewHtml ? (
                  <iframe
                    title={`Preview: ${currentTemplate.name}`}
                    srcDoc={previewHtml}
                    className="h-full min-h-[70vh] w-full border-0"
                    sandbox="allow-same-origin"
                  />
                ) : (
                  <div className="flex h-64 items-center justify-center text-base-content/50">
                    Could not load preview
                  </div>
                )}
              </div>
            </SectionCard>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-lg border border-base-300 border-dashed bg-base-100">
              <p className="text-base-content/50">Select a template to preview</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
