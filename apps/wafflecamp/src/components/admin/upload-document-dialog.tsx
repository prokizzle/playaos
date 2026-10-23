"use client";

import { useRef, useState } from "react";

import { type FileWithPreview, useSupabaseUpload } from "@/hooks/use-supabase-upload";
import { isExternalUrl } from "@/lib/documents/external-url";
import type { Result } from "@/lib/errors/result";
import type { GoogleDriveItem } from "@/types/documents";

export interface UploadDocumentDialogActions {
  createUploadUrl: (input: {
    fileName: string;
    contentType: string;
  }) => Promise<Result<{ uploadUrl: string; path: string }>>;
  create: (data: {
    name: string;
    description?: string;
    document_type: "required" | "resource" | "bike_waiver";
    deadline?: string | null;
    file_path?: string | null;
    external_url?: string | null;
  }) => Promise<Result<void>>;
  browseDrive: (
    folderId?: string,
    searchQuery?: string,
  ) => Promise<Result<{ files: GoogleDriveItem[]; path: Array<{ id: string; name: string }> }>>;
}

interface UploadDocumentDialogProps {
  actions: UploadDocumentDialogActions;
}

export function UploadDocumentDialog({ actions }: UploadDocumentDialogProps) {
  const [documentType, setDocumentType] = useState<"required" | "resource">("resource");
  const [contentSource, setContentSource] = useState<"upload" | "external">("upload");
  const [externalUrl, setExternalUrl] = useState("");
  const [driveItems, setDriveItems] = useState<GoogleDriveItem[]>([]);
  const [drivePath, setDrivePath] = useState<Array<{ id: string; name: string }>>([]);
  const [driveFolderId, setDriveFolderId] = useState<string | undefined>(undefined);
  const [driveQuery, setDriveQuery] = useState("");
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const latestDriveCallIdRef = useRef(0);

  const year = new Date().getFullYear();
  const upload = useSupabaseUpload({
    bucketName: "documents",
    uploadFile: async (file) => {
      const result = await actions.createUploadUrl({ fileName: file.name, contentType: file.type });
      if (!result.success) throw new Error(result.error);
      const response = await fetch(result.data.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": file.type },
        body: file,
      });
      if (!response.ok) throw new Error("File upload failed. Please try again.");
      return { path: result.data.path };
    },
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
    maxFileSize: 100 * 1024 * 1024,
  });

  const { getRootProps, getInputProps, isDragActive } = upload;

  async function loadDriveItems(folderId?: string, query?: string) {
    const callId = ++latestDriveCallIdRef.current;
    setLoadingDrive(true);
    setDriveError(null);
    try {
      const result = await actions.browseDrive(folderId, query);
      if (callId !== latestDriveCallIdRef.current) {
        return;
      }

      if (!result.success) {
        setDriveError(result.error || "Failed to browse Google Drive");
        setDriveItems([]);
        setDrivePath([]);
        setDriveFolderId(undefined);
        return;
      }

      setDriveItems(result.data.files);
      setDrivePath(result.data.path);
      setDriveFolderId(folderId);
    } catch (_driveBrowseError) {
      if (callId !== latestDriveCallIdRef.current) {
        return;
      }
      setDriveError("Failed to browse Google Drive");
      setDriveItems([]);
      setDrivePath([]);
      setDriveFolderId(undefined);
    } finally {
      if (callId === latestDriveCallIdRef.current) {
        setLoadingDrive(false);
      }
    }
  }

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
      let externalUrlValue: string | null = null;

      if (contentSource === "upload" && upload.files.length > 0) {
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
      } else if (contentSource === "external") {
        const rawUrl = externalUrl.trim();
        if (!isExternalUrl(rawUrl)) {
          setError("Please enter a valid HTTP or HTTPS URL");
          setSaving(false);
          return;
        }
        externalUrlValue = rawUrl;
      }

      const result = await actions.create({
        name,
        description,
        document_type: documentType,
        deadline,
        file_path: filePath,
        external_url: externalUrlValue,
      });

      if (result.success) {
        resetAndClose();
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
    setContentSource("upload");
    setExternalUrl("");
    setDriveItems([]);
    setDrivePath([]);
    setDriveFolderId(undefined);
    setDriveQuery("");
    setDriveError(null);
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
      <button type="button" className="btn btn-outline" onClick={() => dialogRef.current?.showModal()}>
        Upload Document
      </button>

      <dialog
        ref={dialogRef}
        className="modal"
        onCancel={(e) => {
          if (isLoading) {
            e.preventDefault();
          }
        }}
        onClose={() => {
          if (!isLoading) {
            resetAndClose();
          }
        }}
      >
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
                <option value="required">Required Document</option>
              </select>
            </fieldset>

            {documentType === "required" && (
              <fieldset className="fieldset">
                <label htmlFor="deadline" className="fieldset-legend">
                  Deadline
                </label>
                <input id="deadline" name="deadline" type="date" className="input input-bordered w-full" />
              </fieldset>
            )}

            <fieldset className="fieldset">
              <span className="fieldset-legend">Content</span>
              <div role="tablist" className="tabs tabs-border mb-4 w-full overflow-x-auto">
                <button
                  type="button"
                  role="tab"
                  className={`tab ${contentSource === "upload" ? "tab-active" : ""}`}
                  onClick={() => {
                    setContentSource("upload");
                    setExternalUrl("");
                    setError(null);
                  }}
                >
                  Upload File
                </button>
                <button
                  type="button"
                  role="tab"
                  className={`tab ${contentSource === "external" ? "tab-active" : ""}`}
                  onClick={() => {
                    setContentSource("external");
                    upload.reset();
                    setError(null);
                    if (driveItems.length === 0) {
                      void loadDriveItems();
                    }
                  }}
                >
                  External Link
                </button>
              </div>

              {contentSource === "upload" ? (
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
              ) : (
                <div className="space-y-3">
                  <input
                    name="external_url"
                    type="url"
                    required
                    value={externalUrl}
                    onChange={(e) => setExternalUrl(e.target.value)}
                    placeholder="https://drive.google.com/file/d/.../view"
                    className="input input-bordered w-full"
                  />

                  <div className="overflow-x-hidden rounded-lg border border-base-300 p-3">
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium text-sm">Google Drive</p>
                      <button
                        type="button"
                        className="btn btn-outline btn-xs"
                        disabled={loadingDrive}
                        onClick={() => loadDriveItems(driveFolderId, driveQuery.trim() || undefined)}
                      >
                        Refresh
                      </button>
                    </div>

                    <div className="mb-2 grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <input
                        value={driveQuery}
                        onChange={(e) => setDriveQuery(e.target.value)}
                        placeholder="Search Drive files..."
                        className="input input-bordered input-sm w-full min-w-0"
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm w-full sm:w-auto"
                        disabled={loadingDrive}
                        onClick={() => loadDriveItems(undefined, driveQuery.trim() || undefined)}
                      >
                        Search
                      </button>
                    </div>

                    {drivePath.length > 0 && (
                      <div className="mb-2 flex flex-wrap gap-1 overflow-x-hidden text-xs">
                        <button type="button" className="link link-hover" onClick={() => loadDriveItems(undefined)}>
                          My Drive
                        </button>
                        {drivePath.map((segment) => (
                          <button
                            key={segment.id}
                            type="button"
                            className="link link-hover max-w-[12rem] truncate sm:max-w-[18rem]"
                            title={segment.name}
                            onClick={() => loadDriveItems(segment.id)}
                          >
                            / {segment.name}
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="max-h-48 overflow-y-auto overflow-x-hidden rounded border border-base-300">
                      {loadingDrive ? (
                        <div className="p-3 text-center text-sm">Loading Drive files...</div>
                      ) : driveError ? (
                        <div className="p-3 text-error text-sm">{driveError}</div>
                      ) : driveItems.length === 0 ? (
                        <div className="p-3 text-base-content/70 text-sm">No files found.</div>
                      ) : (
                        <ul className="divide-y divide-base-300">
                          {driveItems.map((item) => (
                            <li key={item.id} className="flex items-center justify-between gap-2 overflow-x-hidden p-2">
                              <div className="min-w-0 flex-1">
                                <p className="truncate font-medium text-sm" title={item.name}>
                                  {item.name}
                                </p>
                                <p className="truncate text-base-content/70 text-xs">{item.mimeType}</p>
                              </div>
                              {item.isFolder ? (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  onClick={() => loadDriveItems(item.id)}
                                >
                                  Open
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-xs"
                                  onClick={() => setExternalUrl(item.webViewLink)}
                                >
                                  Use Link
                                </button>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </div>
                </div>
              )}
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
                  {upload.loading ? "Uploading file..." : "Saving..."}
                </>
              ) : (
                "Upload"
              )}
            </button>
          </form>
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit" disabled={isLoading}>
            close
          </button>
        </form>
      </dialog>
    </>
  );
}
