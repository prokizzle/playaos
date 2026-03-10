"use client";

import { useRef, useState } from "react";

import { AlertCircle, CheckCircle, Download, Upload, X } from "lucide-react";

import { mapColumns, parseCSV, type ValidationResult, validateRows } from "@/lib/csv/parse";

import { bulkCreateUsers, sendWelcomeBroadcast, validateImportEmails } from "./import-actions";

type Step = "upload" | "preview" | "importing";

interface ImportState {
  step: Step;
  fileName: string;
  headers: string[];
  mapping: ReturnType<typeof mapColumns>;
  validationResults: ValidationResult[];
  importResult: { created: number; failed: number; errors: string[]; broadcastId?: string } | null;
  isValidating: boolean;
  isImporting: boolean;
  error: string | null;
  sendWelcomeEmail: boolean;
}

const initialState: ImportState = {
  step: "upload",
  fileName: "",
  headers: [],
  mapping: {},
  validationResults: [],
  importResult: null,
  isValidating: false,
  isImporting: false,
  error: null,
  sendWelcomeEmail: false,
};

export function ImportMembersModal() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<ImportState>(initialState);

  function open() {
    setState(initialState);
    dialogRef.current?.showModal();
  }

  function close() {
    dialogRef.current?.close();
    setState(initialState);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;

    setState((s) => ({ ...s, error: null, isValidating: true, fileName: file.name }));

    const text = await file.text();
    const { headers, rows } = parseCSV(text);

    if (rows.length === 0) {
      setState((s) => ({ ...s, isValidating: false, error: "CSV file is empty or has no data rows." }));
      return;
    }

    const mapping = mapColumns(headers);

    if (mapping.name === undefined || mapping.email === undefined) {
      setState((s) => ({
        ...s,
        isValidating: false,
        error: `CSV must have "name" and "email" columns. Detected columns: ${headers.join(", ")}`,
      }));
      return;
    }

    // Client-side validation
    const clientResults = validateRows(rows, mapping);

    // Server-side duplicate check
    const validEmails = clientResults.filter((r) => r.valid).map((r) => r.data.email);

    let serverDuplicates: string[] = [];
    if (validEmails.length > 0) {
      const serverResult = await validateImportEmails(validEmails);
      if ("error" in serverResult) {
        setState((s) => ({ ...s, isValidating: false, error: serverResult.error }));
        return;
      }
      serverDuplicates = serverResult.duplicates;
    }

    // Mark server duplicates as invalid
    const finalResults = clientResults.map((r) => {
      if (r.valid && serverDuplicates.includes(r.data.email)) {
        return { ...r, valid: false, error: `Email already exists in system: ${r.data.email}` };
      }
      return r;
    });

    setState((s) => ({
      ...s,
      step: "preview",
      headers,
      mapping,
      validationResults: finalResults,
      isValidating: false,
    }));
  }

  function removeRow(rowIndex: number) {
    setState((s) => ({
      ...s,
      validationResults: s.validationResults.filter((r) => r.rowIndex !== rowIndex),
    }));
  }

  async function handleImport() {
    setState((s) => ({ ...s, step: "importing", isImporting: true, error: null }));

    const validRows = state.validationResults.filter((r) => r.valid).map((r) => r.data);

    // Step 1: Create users
    const createResult = await bulkCreateUsers(validRows);

    if ("error" in createResult) {
      setState((s) => ({ ...s, isImporting: false, error: createResult.error }));
      return;
    }

    // Step 2: Send welcome broadcast (only if toggled on)
    let broadcastId: string | undefined;
    if (createResult.created > 0 && state.sendWelcomeEmail) {
      const broadcastResult = await sendWelcomeBroadcast(validRows);
      if (!("error" in broadcastResult)) {
        broadcastId = broadcastResult.broadcastId;
      }
    }

    setState((s) => ({
      ...s,
      isImporting: false,
      importResult: { ...createResult, broadcastId },
    }));
  }

  function downloadTemplate() {
    const csv = "name,email,phone,playa_name,year_joined,attending_this_year,role,status\n";
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "import-members-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  const validCount = state.validationResults.filter((r) => r.valid).length;
  const errorCount = state.validationResults.filter((r) => !r.valid).length;

  return (
    <>
      <button type="button" onClick={open} className="btn btn-secondary">
        <Upload className="h-4 w-4" />
        Import Members
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-4xl">
          {/* Header */}
          <div className="flex items-center justify-between">
            <h3 className="font-bold text-lg">Import Members</h3>
            <button type="button" onClick={close} className="btn btn-ghost btn-sm btn-square">
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Steps indicator */}
          <ul className="steps steps-horizontal my-6 w-full">
            <li className="step step-primary">Upload</li>
            <li className={`step ${state.step !== "upload" ? "step-primary" : ""}`}>Preview</li>
            <li className={`step ${state.step === "importing" ? "step-primary" : ""}`}>Import</li>
          </ul>

          {/* Error banner */}
          {state.error && (
            <div className="alert alert-error mb-4">
              <AlertCircle className="h-4 w-4" />
              <span>{state.error}</span>
            </div>
          )}

          {/* Step 1: Upload */}
          {state.step === "upload" && (
            <div className="flex flex-col items-center gap-4 py-8">
              <p className="text-center text-base-content/60">
                Upload a CSV file with <strong>name</strong> and <strong>email</strong> columns.
                <br />
                Optional columns: phone, playa_name, year_joined, attending_this_year, role, status.
              </p>
              <button type="button" onClick={downloadTemplate} className="btn btn-outline btn-sm">
                <Download className="h-4 w-4" />
                Download Template CSV
              </button>
              <input
                type="file"
                accept=".csv"
                onChange={handleFileChange}
                className="file-input file-input-bordered w-full max-w-sm"
              />
              {state.isValidating && <span className="loading loading-spinner loading-md" />}
            </div>
          )}

          {/* Step 2: Preview */}
          {state.step === "preview" && (
            <div className="space-y-4">
              <div className="flex items-center gap-4">
                <span className="badge badge-success gap-1">
                  <CheckCircle className="h-3 w-3" /> {validCount} valid
                </span>
                {errorCount > 0 && (
                  <span className="badge badge-error gap-1">
                    <AlertCircle className="h-3 w-3" /> {errorCount} errors
                  </span>
                )}
              </div>

              <div className="max-h-96 overflow-auto">
                <table className="table-sm table">
                  <thead>
                    <tr>
                      <th />
                      <th>Name</th>
                      <th>Email</th>
                      {state.mapping.phone !== undefined && <th>Phone</th>}
                      {state.mapping.playa_name !== undefined && <th>Playa Name</th>}
                      {state.mapping.attending_this_year !== undefined && <th>Attending</th>}
                      <th>Result</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {state.validationResults.map((row) => (
                      <tr key={row.rowIndex} className={row.valid ? "" : "bg-error/10"}>
                        <td>
                          {row.valid ? (
                            <CheckCircle className="h-4 w-4 text-success" />
                          ) : (
                            <AlertCircle className="h-4 w-4 text-error" />
                          )}
                        </td>
                        <td>{row.data.name || "\u2014"}</td>
                        <td>{row.data.email || "\u2014"}</td>
                        {state.mapping.phone !== undefined && <td>{row.data.phone || "\u2014"}</td>}
                        {state.mapping.playa_name !== undefined && <td>{row.data.playa_name || "\u2014"}</td>}
                        {state.mapping.attending_this_year !== undefined && (
                          <td>
                            {row.data.attending_this_year === true
                              ? "Yes"
                              : row.data.attending_this_year === false
                                ? "No"
                                : "\u2014"}
                          </td>
                        )}
                        <td>
                          {row.valid ? (
                            <span className="text-success text-xs">Ready</span>
                          ) : (
                            <span className="text-error text-xs">{row.error}</span>
                          )}
                        </td>
                        <td>
                          <button
                            type="button"
                            onClick={() => removeRow(row.rowIndex)}
                            className="btn btn-ghost btn-xs"
                            title="Remove row"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="modal-action justify-between">
                <label className="label cursor-pointer gap-2">
                  <input
                    type="checkbox"
                    className="checkbox checkbox-sm"
                    checked={state.sendWelcomeEmail}
                    onChange={(e) => setState((s) => ({ ...s, sendWelcomeEmail: e.target.checked }))}
                  />
                  <span className="label-text">Send welcome email</span>
                </label>
                <div className="flex gap-2">
                  <button type="button" onClick={() => setState((s) => ({ ...s, step: "upload" }))} className="btn">
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleImport}
                    disabled={validCount === 0 || errorCount > 0}
                    className="btn btn-primary"
                  >
                    Import {validCount} Members
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Step 3: Importing / Summary */}
          {state.step === "importing" && (
            <div className="flex flex-col items-center gap-4 py-8">
              {state.isImporting ? (
                <>
                  <span className="loading loading-spinner loading-lg" />
                  <p>Importing members{state.sendWelcomeEmail ? " and preparing welcome email" : ""}...</p>
                </>
              ) : state.importResult ? (
                <>
                  <CheckCircle className="h-12 w-12 text-success" />
                  <h4 className="font-semibold text-lg">Import Complete</h4>
                  <p>
                    {state.importResult.created} members imported.
                    {state.importResult.failed > 0 && ` ${state.importResult.failed} failed.`}
                  </p>
                  {state.importResult.broadcastId && (
                    <p className="text-base-content/60">Welcome email broadcast sent.</p>
                  )}
                  {!state.importResult.broadcastId && state.importResult.created > 0 && state.sendWelcomeEmail && (
                    <p className="text-warning">
                      Welcome email broadcast could not be sent. You can send it manually from the Email page.
                    </p>
                  )}
                  {!state.sendWelcomeEmail && state.importResult.created > 0 && (
                    <p className="text-base-content/60">
                      Welcome email was skipped. You can send invites from the Members page.
                    </p>
                  )}
                  {state.importResult.errors.length > 0 && (
                    <div className="w-full rounded bg-error/10 p-4">
                      <p className="mb-2 font-medium text-error">Failed rows:</p>
                      <ul className="list-disc pl-4 text-sm">
                        {state.importResult.errors.map((err) => (
                          <li key={err}>{err}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                  <div className="modal-action">
                    <button type="button" onClick={close} className="btn btn-primary">
                      Done
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
