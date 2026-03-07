"use client";

import { useState } from "react";

import { RichTextEditor } from "@/components/content-editor/rich-text-editor";
import { SectionCard } from "@/components/ui/section-card";

import { saveEmailTemplate, TEMPLATE_VARIABLES } from "./actions";

const TEMPLATE_KEYS = Object.keys(TEMPLATE_VARIABLES);

export default function EmailTemplatesPage() {
  const [selectedKey, setSelectedKey] = useState(TEMPLATE_KEYS[0]);
  const [subject, setSubject] = useState("");
  const [bodyRich, setBodyRich] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    await saveEmailTemplate(selectedKey, subject, bodyRich);
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };

  return (
    <div className="space-y-6">
      <h1 className="font-bold text-3xl">Email Templates</h1>

      <SectionCard title="Template">
        <div className="space-y-4">
          <div>
            <label className="fieldset-legend mb-2 block" htmlFor="template-select">
              Template
            </label>
            <select
              id="template-select"
              className="select select-bordered w-full max-w-sm"
              value={selectedKey}
              onChange={(e) => setSelectedKey(e.target.value)}
            >
              {TEMPLATE_KEYS.map((k) => (
                <option key={k} value={k}>
                  {k.replace(/_/g, " ")}
                </option>
              ))}
            </select>
          </div>

          <p className="text-base-content/60 text-sm">
            Available variables:{" "}
            {(TEMPLATE_VARIABLES[selectedKey] ?? []).map((v) => (
              <code key={v} className="mr-1 rounded bg-base-200 px-1 font-mono text-xs">
                {`{{${v}}}`}
              </code>
            ))}
          </p>
        </div>
      </SectionCard>

      <SectionCard title="Compose">
        <div className="space-y-4">
          <fieldset className="fieldset">
            <label className="fieldset-legend" htmlFor="subject-input">
              Subject
            </label>
            <input
              id="subject-input"
              className="input input-bordered w-full"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Email subject line"
            />
          </fieldset>

          <div>
            <p className="fieldset-legend mb-2">Body</p>
            <div className="min-h-48 rounded-lg border border-base-300 bg-base-100 p-4">
              <RichTextEditor value={bodyRich} onChange={setBodyRich} placeholder="Write your email template here…" />
            </div>
          </div>

          <button type="button" className="btn btn-primary" disabled={saving || !subject} onClick={handleSave}>
            {saving ? <span className="loading loading-spinner" /> : saved ? "Saved ✓" : "Save template"}
          </button>
        </div>
      </SectionCard>
    </div>
  );
}
