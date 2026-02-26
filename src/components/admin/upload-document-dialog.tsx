"use client";

import { useRef, useState } from "react";

import { EmbedUpdateTemplateV1 } from "@documenso/embed-react";

import { type FileWithPreview, useSupabaseUpload } from "@/hooks/use-supabase-upload";

export interface UploadDocumentDialogActions {
  create: (data: {
    name: string;
    description?: string;
    document_type: string;
    deadline?: string | null;
    file_path?: string | null;
    requires_esignature?: boolean;
  }) => Promise<{ error?: string; success?: boolean; documensoTemplateId?: number }>;
  getPresignToken: () => Promise<{ token: string; host: string }>;
}

interface UploadDocumentDialogProps {
  actions: UploadDocumentDialogActions;
}

type DialogStep = "form" | "field-placement";

export function UploadDocumentDialog({ actions }: UploadDocumentDialogProps) {
  const [documentType, setDocumentType] = useState<"required" | "resource">("resource");
  const [requiresEsignature, setRequiresEsignature] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [step, setStep] = useState<DialogStep>("form");
  const [templateId, setTemplateId] = useState<number | null>(null);
  const [presignToken, setPresignToken] = useState<string | null>(null);
  const [documensoHost, setDocumensoHost] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const year = new Date().getFullYear();
  const upload = useSupabaseUpload({
    bucketName: "documents",
    path: `${year}`,
    allowedMimeTypes: [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "video/mp4",
      "video/webm",
      "video/ogg",
      "video/quicktime",
    ],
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

      // Create document record (and Documenso template if e-signature)
      const result = await actions.create({
        name,
        description,
        document_type: documentType,
        deadline,
        file_path: filePath,
        requires_esignature: isEsig,
      });

      if (result.success) {
        // If e-signature, transition to field placement step
        if (isEsig && result.documensoTemplateId) {
          try {
            const presign = await actions.getPresignToken();
            setTemplateId(result.documensoTemplateId);
            setPresignToken(presign.token);
            setDocumensoHost(presign.host);
            setStep("field-placement");
          } catch {
            // Template created but presign failed — still close, admin can edit in Documenso dashboard
            resetAndClose();
          }
        } else {
          resetAndClose();
        }
      } else if (result.error) {
        setError(result.error);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "An unexpected error occurred");
    } finally {
      setSaving(false);
    }
  }

  function resetAndClose() {
    formRef.current?.reset();
    setDocumentType("resource");
    setRequiresEsignature(false);
    setError(null);
    setStep("form");
    setTemplateId(null);
    setPresignToken(null);
    setDocumensoHost(null);
    upload.reset();
    dialogRef.current?.close();
  }

  function handleClose() {
    // If we're on the field placement step, just close — template is already saved
    resetAndClose();
  }

  function removeFile(file: FileWithPreview) {
    upload.setFiles(upload.files.filter((f) => f.name !== file.name));
  }

  const isLoading = saving || upload.loading;

  return (
    <>
      <button type="button" className="btn btn-primary" onClick={() => dialogRef.current?.showModal()}>
        Upload Document
      </button>

      <dialog
        ref={dialogRef}
        className={`modal ${step === "field-placement" ? "modal-bottom sm:modal-middle" : ""}`}
        onClose={handleClose}
      >
        <div className={`modal-box ${step === "field-placement" ? "h-[85vh] max-w-5xl" : ""}`}>
          {step === "form" ? (
            <>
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
                  <textarea
                    id="description"
                    name="description"
                    className="textarea textarea-bordered w-full"
                    rows={2}
                  />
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
                          onChange={(e) => setRequiresEsignature(e.target.checked)}
                        />
                        <span className="text-sm">
                          {requiresEsignature ? "E-signature required (Documenso)" : "Checkbox acknowledgment"}
                        </span>
                      </label>
                      {requiresEsignature && (
                        <p className="mt-1 text-base-content/60 text-xs">
                          After uploading, you'll place signature fields on the PDF.
                        </p>
                      )}
                    </fieldset>
                  </>
                )}

                <fieldset className="fieldset">
                  {/* biome-ignore lint/a11y/noLabelWithoutControl: DaisyUI fieldset-legend pattern, input is inside dropzone below */}
                  <label className="fieldset-legend">File (PDF recommended)</label>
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
                        <p className="text-sm">PDF, DOC, DOCX, MP4, WebM up to 100MB</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {upload.files.map((file) => (
                          <div key={file.name} className="flex items-center justify-between rounded bg-base-200 p-2">
                            <span className="flex-1 truncate">{file.name}</span>
                            <button
                              type="button"
                              className="btn btn-ghost btn-xs"
                              onClick={(e) => {
                                e.stopPropagation();
                                removeFile(file);
                              }}
                            >
                              ✕
                            </button>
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

                <button type="submit" className="btn btn-primary w-full" disabled={isLoading}>
                  {isLoading ? (
                    <>
                      <span className="loading loading-spinner loading-sm" />
                      {upload.loading ? "Uploading file..." : "Creating template..."}
                    </>
                  ) : requiresEsignature ? (
                    "Upload & Place Signature Fields"
                  ) : (
                    "Upload"
                  )}
                </button>
              </form>
            </>
          ) : (
            <>
              <h3 className="font-bold text-lg">Place Signature Fields</h3>
              <p className="text-base-content/60 text-sm">
                Drag signature, name, and date fields onto the document where members should sign.
              </p>

              {presignToken && documensoHost && templateId ? (
                <div className="mt-4 h-[calc(85vh-10rem)]">
                  <EmbedUpdateTemplateV1
                    className="h-full w-full"
                    host={documensoHost}
                    presignToken={presignToken}
                    templateId={templateId}
                    onlyEditFields
                    onTemplateUpdated={() => resetAndClose()}
                  />
                </div>
              ) : (
                <div className="flex h-64 items-center justify-center">
                  <span className="loading loading-spinner loading-lg" />
                </div>
              )}

              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className="btn btn-outline" onClick={resetAndClose}>
                  Skip (use defaults)
                </button>
              </div>
            </>
          )}
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
