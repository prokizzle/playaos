"use client";

import { useRef, useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Button } from "@playaos/ui-kit";

import { type FileWithPreview, useR2Upload } from "@/hooks/use-r2-upload";
export interface UploadDocumentDialogActions {
  create: (data: {
    name: string;
    description?: string;
    document_type: string;
    deadline?: string | null;
    file_path?: string | null;
    requires_esignature?: boolean;
  }) => Promise<{ error?: string; success?: boolean }>;
}

interface UploadDocumentDialogProps {
  /** The year of the event scope the page rendered; it prefixes the storage key (ADR-132). */
  year: number;
  actions: UploadDocumentDialogActions;
}

export function UploadDocumentDialog({ year, actions }: UploadDocumentDialogProps) {
  const [documentType, setDocumentType] = useState<"required" | "resource">("resource");
  const [requiresEsignature, setRequiresEsignature] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const ALL_MIME_TYPES = [
    "application/pdf",
    "application/msword",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "video/mp4",
    "video/webm",
    "video/ogg",
    "video/quicktime",
  ];
  const PDF_ONLY_MIME_TYPES = ["application/pdf"];

  const allowedMimeTypes = documentType === "required" && requiresEsignature ? PDF_ONLY_MIME_TYPES : ALL_MIME_TYPES;

  const upload = useR2Upload({
    bucketName: "documents",
    path: `${year}`,
    allowedMimeTypes,
    maxFiles: 1,
    maxFileSize: 100 * 1024 * 1024, // 100MB
  });

  const { getRootProps, getInputProps, isDragActive } = upload;

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSaving(true);

    try {
      const formData = new FormData(e.currentTarget);
      const name = formData.get("name") as string;
      const description = formData.get("description") as string;
      const deadline = documentType === "required" ? (formData.get("deadline") as string) || null : null;

      let filePath: string | null = null;

      // Upload file if selected
      if (upload.files.length > 0) {
        const uploadResult = await upload.onUpload();
        if (uploadResult.errors.length > 0) {
          setError(uploadResult.errors.map((e) => e.message).join(", "));
          setSaving(false);
          return;
        }
        if (uploadResult.successes.length === 0) {
          setError("File upload failed. Please try again.");
          setSaving(false);
          return;
        }
        filePath = uploadResult.successes[0]?.path || null;
      }

      const isEsig = documentType === "required" && requiresEsignature;

      const result = await actions.create({
        name,
        description,
        document_type: documentType,
        deadline,
        file_path: filePath,
        requires_esignature: isEsig,
      });

      if (result.success) {
        resetAndClose();
      } else if (result.error) {
        setError(result.error);
      }
    } catch (e) {
      logError(e, { action: "uploadDocumentDialog.create" });
      setError("An unexpected error occurred. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function resetAndClose() {
    formRef.current?.reset();
    setDocumentType("resource");
    setRequiresEsignature(false);
    setError(null);
    upload.reset();
    dialogRef.current?.close();
  }

  function removeFile(file: FileWithPreview) {
    upload.setFiles(upload.files.filter((f) => f.name !== file.name));
  }

  const isLoading = saving || upload.loading;

  return (
    <>
      <Button variant="primary" onClick={() => dialogRef.current?.showModal()}>
        Upload Document
      </Button>

      <dialog ref={dialogRef} className="modal" onClose={resetAndClose}>
        <div className="modal-box">
          <h3 className="font-bold text-lg">Upload Document</h3>

          <form ref={formRef} onSubmit={handleSubmit} className="mt-4 space-y-4">
            <fieldset className="fieldset">
              <label htmlFor="name" className="fieldset-legend">
                Document Name
              </label>
              <input id="name" name="name" className="input input-bordered w-full" required />
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="description" className="fieldset-legend">
                Description
              </label>
              <textarea id="description" name="description" className="textarea textarea-bordered w-full" rows={2} />
            </fieldset>

            <fieldset className="fieldset">
              <label htmlFor="document_type" className="fieldset-legend">
                Document Type
              </label>
              <select
                id="document_type"
                name="document_type"
                className="select select-bordered w-full"
                value={documentType}
                onChange={(e) => setDocumentType(e.target.value as "required" | "resource")}
              >
                <option value="resource">Informational Resource</option>
                <option value="required">Needs Signature</option>
              </select>
            </fieldset>

            {documentType === "required" && (
              <>
                <fieldset className="fieldset">
                  <label htmlFor="deadline" className="fieldset-legend">
                    Deadline
                  </label>
                  <input id="deadline" name="deadline" type="date" className="input input-bordered w-full" />
                </fieldset>

                <fieldset className="fieldset">
                  <span className="fieldset-legend">Signature Type</span>
                  <label className="flex cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      className="toggle toggle-primary"
                      checked={requiresEsignature}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setRequiresEsignature(checked);
                        // Clear any non-PDF files when restricting to PDF-only
                        if (checked) {
                          upload.setFiles(upload.files.filter((f) => f.type === "application/pdf"));
                        }
                      }}
                    />
                    <span className="text-sm">
                      {requiresEsignature ? "E-signature required (native)" : "Checkbox acknowledgment"}
                    </span>
                  </label>
                  {requiresEsignature && (
                    <p className="mt-1 text-base-content/60 text-xs">
                      PDF files only — signatures are overlaid onto the PDF.
                    </p>
                  )}
                </fieldset>
              </>
            )}

            <fieldset className="fieldset">
              {/* biome-ignore lint/a11y/noLabelWithoutControl: DaisyUI fieldset-legend pattern, input is inside dropzone below */}
              <label className="fieldset-legend">
                {documentType === "required" && requiresEsignature ? "File (PDF required)" : "File (PDF recommended)"}
              </label>
              <div
                {...getRootProps()}
                className={`cursor-pointer rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
                  isDragActive ? "border-primary bg-primary/10" : "border-base-300 hover:border-primary"
                }`}
              >
                <input {...getInputProps()} />
                {upload.files.length === 0 ? (
                  <div className="text-base-content/60">
                    <p className="mb-1">Drag & drop a file here, or click to select</p>
                    <p className="text-sm">
                      {documentType === "required" && requiresEsignature
                        ? "PDF only up to 100MB"
                        : "PDF, DOC, DOCX, MP4, WebM up to 100MB"}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {upload.files.map((file) => (
                      <div key={file.name} className="flex items-center justify-between rounded bg-base-200 p-2">
                        <span className="flex-1 truncate">{file.name}</span>
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={(e) => {
                            e.stopPropagation();
                            removeFile(file);
                          }}
                          aria-label="Remove file"
                        >
                          ✕
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </fieldset>

            {(error || upload.errors.length > 0) && (
              <div className="alert alert-error">
                <span>{error || upload.errors.map((e) => e.message).join(", ")}</span>
              </div>
            )}

            <Button variant="primary" className="w-full" type="submit" loading={isLoading}>
              {isLoading ? (
                <>
                  <span className="loading loading-spinner loading-sm" />
                  {upload.loading ? "Uploading file..." : "Saving..."}
                </>
              ) : (
                "Upload"
              )}
            </Button>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
