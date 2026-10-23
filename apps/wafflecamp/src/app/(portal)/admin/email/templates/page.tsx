"use client";

import { useCallback, useEffect, useState } from "react";

import Link from "next/link";

import { PageHeader } from "@/components/page-header";
import type { EmailPreviewId } from "@/lib/email/preview-metadata";
import { EMAIL_PREVIEW_METADATA } from "@/lib/email/preview-metadata";
import { REACT_ONLY_TYPES } from "@/lib/email/template-variables";

import { getEmailPreviewHtml, syncEmailTemplates } from "../actions";

const CATEGORIES = [...new Set(EMAIL_PREVIEW_METADATA.map((t) => t.category))];

export default function EmailTemplatesPage() {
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

  const loadPreview = useCallback(async (templateId: EmailPreviewId) => {
    setLoading(true);
    setPreviewHtml(null);
    try {
      const html = await getEmailPreviewHtml(templateId);
      setPreviewHtml(html ?? "");
    } catch {
      setPreviewHtml(null);
    } finally {
      setLoading(false);
    }
  }, []);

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
    if (selectedTemplate) {
      loadPreview(selectedTemplate);
    } else {
      setPreviewHtml(null);
    }
  }, [selectedTemplate, loadPreview]);

  return (
    <div className="container py-6">
      <div className="mb-6">
        <PageHeader
          title="Email Templates"
          subtitle="Preview rendered email templates as they would appear when sent"
          actions={
            <button type="button" onClick={handleSync} disabled={syncing} className="btn btn-outline btn-sm">
              {syncing ? <span className="loading loading-spinner loading-xs" /> : null}
              Sync to Resend
            </button>
          }
        />
      </div>

      {syncResult && (
        <div className={`alert mb-6 ${syncResult.startsWith("Error") ? "alert-error" : "alert-info"}`}>
          <span>{syncResult}</span>
          <button type="button" onClick={() => setSyncResult(null)} className="btn btn-ghost btn-xs">
            Dismiss
          </button>
        </div>
      )}

      {/* Category filter */}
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
        {/* Template list */}
        <div className="space-y-2">
          <h2 className="font-semibold text-lg">Templates</h2>
          <div className="divide-y divide-base-200 rounded-lg border border-base-200">
            {filteredTemplates.map((template) => (
              <button
                key={template.id}
                type="button"
                className={`w-full p-4 text-left transition hover:bg-base-200 ${
                  selectedTemplate === template.id ? "bg-base-200" : ""
                }`}
                onClick={() => setSelectedTemplate(template.id)}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-medium">{template.name}</div>
                    <div className="text-base-content/60 text-sm">{template.description}</div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <span className="badge badge-ghost badge-sm">{template.category}</span>
                    {REACT_ONLY_TYPES.has(template.id as never) ? (
                      <span className="badge badge-warning badge-sm">Code-only</span>
                    ) : (
                      <span className="badge badge-success badge-sm">Resend-managed</span>
                    )}
                    <Link
                      href={`/admin/email/preview/${template.id}`}
                      className="text-primary text-xs hover:underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      CMS Preview &rarr;
                    </Link>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>

        {/* Preview pane: rendered email in iframe */}
        <div className="space-y-2">
          <h2 className="font-semibold text-lg">Preview</h2>
          {currentTemplate ? (
            <div className="rounded-lg border border-base-200 bg-base-100">
              <div className="flex items-start justify-between border-base-200 border-b bg-base-100 px-4 py-2">
                <div>
                  <div className="font-medium">{currentTemplate.name}</div>
                  <div className="text-base-content/60 text-sm">{currentTemplate.description}</div>
                </div>
                {!REACT_ONLY_TYPES.has(currentTemplate.id as never) && (
                  <a
                    href="https://resend.com/templates"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-ghost btn-xs text-primary"
                  >
                    Edit in Resend &rarr;
                  </a>
                )}
              </div>
              <div className="relative bg-base-200/30" style={{ minHeight: "70vh" }}>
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
                    style={{ minHeight: "70vh" }}
                  />
                ) : (
                  <div className="flex h-64 items-center justify-center text-base-content/50">
                    Could not load preview
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="flex h-64 items-center justify-center rounded-lg border border-base-200 border-dashed">
              <p className="text-base-content/50">Select a template to preview</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
