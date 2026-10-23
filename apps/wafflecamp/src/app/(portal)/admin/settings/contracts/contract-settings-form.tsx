"use client";

import { useEffect, useMemo, useRef, useState } from "react";

import { Plus, Trash2 } from "lucide-react";

import { renderContractHtml } from "@/lib/documents/contract-template";
import type { Result } from "@/lib/errors/result";
import type { LetterheadConfig } from "@/types/documents";

export interface ContractSettingsFormActions {
  updateSettings: (data: {
    campName: string;
    legalEntity: string;
    addressLines: string[];
    footerText: string | null;
    logoPath?: string | null;
  }) => Promise<Result<void>>;
}

interface ContractSettingsFormProps {
  initialValues: LetterheadConfig;
  actions: ContractSettingsFormActions;
}

export function ContractSettingsForm({ initialValues, actions }: ContractSettingsFormProps) {
  const [campName, setCampName] = useState(initialValues.campName);
  const [legalEntity, setLegalEntity] = useState(initialValues.legalEntity);
  const addressKeyCounter = useRef(0);
  const [addressEntries, setAddressEntries] = useState<{ key: number; value: string }[]>(() => {
    const lines = initialValues.addressLines.length > 0 ? initialValues.addressLines : [""];
    return lines.map((value) => ({ key: addressKeyCounter.current++, value }));
  });
  const addressLines = useMemo(() => addressEntries.map((e) => e.value), [addressEntries]);
  const [footerText, setFooterText] = useState(initialValues.footerText ?? "");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const successTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
    };
  }, []);

  const previewHtml = useMemo(
    () =>
      renderContractHtml({
        template: {
          campName: campName || "Camp Name",
          legalEntity: legalEntity || "Legal Entity",
          logoUrl: initialValues.logoUrl,
          addressLines: addressLines.filter((l) => l.trim()),
          footerText: footerText.trim() || null,
        },
        documentName: "Sample Contract",
        sections: [
          {
            id: "preview",
            title: "Section Preview",
            bodyHtml: "<p>This is a preview of how your contract letterhead will appear.</p>",
            sortOrder: 1,
          },
        ],
      }),
    [campName, legalEntity, addressLines, footerText, initialValues.logoUrl],
  );

  function addAddressLine() {
    setAddressEntries((prev) => [...prev, { key: addressKeyCounter.current++, value: "" }]);
  }

  function updateAddressLine(index: number, value: string) {
    setAddressEntries((prev) => prev.map((entry, i) => (i === index ? { ...entry, value } : entry)));
  }

  function removeAddressLine(index: number) {
    setAddressEntries((prev) => prev.filter((_, i) => i !== index));
  }

  async function handleSave() {
    setSaving(true);
    setErrorMsg(null);
    const result = await actions.updateSettings({
      campName,
      legalEntity,
      addressLines,
      footerText: footerText.trim() || null,
      logoPath: initialValues.logoUrl,
    });
    setSaving(false);
    if (result.success) {
      setToast("Settings saved");
      if (successTimerRef.current) clearTimeout(successTimerRef.current);
      successTimerRef.current = setTimeout(() => setToast(null), 3000);
    } else {
      setErrorMsg(result.error ?? "Failed to save settings");
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {/* Form panel */}
      <div className="card bg-base-100 shadow">
        <div className="card-body space-y-4">
          <h2 className="card-title">Letterhead Details</h2>

          <div className="fieldset">
            <label className="fieldset-legend" htmlFor="campName">
              Camp Name
            </label>
            <input
              id="campName"
              type="text"
              className="input input-bordered w-full"
              value={campName}
              onChange={(e) => setCampName(e.target.value)}
              placeholder="Waffles & House"
            />
          </div>

          <div className="fieldset">
            <label className="fieldset-legend" htmlFor="legalEntity">
              Legal Entity
            </label>
            <input
              id="legalEntity"
              type="text"
              className="input input-bordered w-full"
              value={legalEntity}
              onChange={(e) => setLegalEntity(e.target.value)}
              placeholder="WaffleCamp LLC"
            />
          </div>

          <div className="fieldset">
            <legend className="fieldset-legend">Address Lines</legend>
            <div className="space-y-2">
              {addressEntries.map((entry, index) => (
                <div key={entry.key} className="flex items-center gap-2">
                  <input
                    type="text"
                    className="input input-bordered flex-1"
                    value={entry.value}
                    onChange={(e) => updateAddressLine(index, e.target.value)}
                    placeholder={`Address line ${index + 1}`}
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm text-error"
                    onClick={() => removeAddressLine(index)}
                    aria-label="Remove address line"
                    disabled={addressEntries.length === 1}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
              <button type="button" className="btn btn-ghost btn-sm gap-1" onClick={addAddressLine}>
                <Plus className="h-4 w-4" />
                Add Line
              </button>
            </div>
          </div>

          <div className="fieldset">
            <label className="fieldset-legend" htmlFor="footerText">
              Footer Text
            </label>
            <textarea
              id="footerText"
              className="textarea textarea-bordered w-full"
              rows={3}
              value={footerText}
              onChange={(e) => setFooterText(e.target.value)}
              placeholder="Optional footer shown at the bottom of all contracts"
            />
          </div>

          {errorMsg && (
            <div role="alert" className="alert alert-error text-sm">
              {errorMsg}
            </div>
          )}

          {toast && (
            <div role="alert" className="alert alert-success text-sm">
              {toast}
            </div>
          )}

          <div className="card-actions justify-end pt-2">
            <button type="button" className="btn btn-primary" onClick={handleSave} disabled={saving}>
              {saving ? <span className="loading loading-spinner loading-sm" /> : null}
              Save Changes
            </button>
          </div>
        </div>
      </div>

      {/* Live preview panel */}
      <div className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <h2 className="card-title">Live Preview</h2>
          <p className="text-base-content/60 text-sm">Updates as you type</p>
        </div>
        <div className="p-0">
          <iframe
            title="Contract letterhead preview"
            srcDoc={previewHtml}
            sandbox="allow-same-origin"
            className="h-[600px] w-full rounded-b-2xl border-0"
          />
        </div>
      </div>
    </div>
  );
}
