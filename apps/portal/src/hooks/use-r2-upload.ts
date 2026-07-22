"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { type FileError, type FileRejection, useDropzone } from "react-dropzone";

interface FileWithPreview extends File {
  preview?: string;
  errors: readonly FileError[];
}

/**
 * Augment a dropped file with a preview URL + rejection errors. react-dropzone 19
 * types `onDrop`/`FileRejection.file` as `FileWithPath`; taking a plain `File` here
 * (which `FileWithPath` satisfies) keeps the cast to our `FileWithPreview` shape valid.
 */
const attachPreview = (file: File, errors: readonly FileError[]): FileWithPreview => {
  const withPreview = file as FileWithPreview;
  withPreview.preview = URL.createObjectURL(file);
  withPreview.errors = errors;
  return withPreview;
};

type UseR2UploadOptions = {
  bucketName: "photos" | "documents";
  path?: string;
  allowedMimeTypes?: string[];
  maxFileSize?: number;
  maxFiles?: number;
};

type UseR2UploadReturn = ReturnType<typeof useR2Upload>;

const useR2Upload = (options: UseR2UploadOptions) => {
  const { bucketName, path, allowedMimeTypes = [], maxFileSize = Number.POSITIVE_INFINITY, maxFiles = 1 } = options;

  const [files, setFiles] = useState<FileWithPreview[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [errors, setErrors] = useState<{ name: string; message: string }[]>([]);
  const [successes, setSuccesses] = useState<string[]>([]);

  const isSuccess = useMemo(() => {
    if (errors.length === 0 && successes.length === 0) {
      return false;
    }
    if (errors.length === 0 && successes.length === files.length) {
      return true;
    }
    return false;
  }, [errors.length, successes.length, files.length]);

  const onDrop = useCallback(
    (acceptedFiles: File[], fileRejections: FileRejection[]) => {
      const validFiles = acceptedFiles
        .filter((file) => !files.find((x) => x.name === file.name))
        .map((file) => attachPreview(file, []));

      const invalidFiles = fileRejections.map(({ file, errors: fileErrors }) => attachPreview(file, fileErrors));

      const newFiles = [...files, ...validFiles, ...invalidFiles];

      setFiles(newFiles);
    },
    [files],
  );

  const dropzoneProps = useDropzone({
    onDrop,
    accept: allowedMimeTypes.length > 0 ? Object.fromEntries(allowedMimeTypes.map((type) => [type, []])) : undefined,
    maxSize: maxFileSize,
    maxFiles: maxFiles,
    multiple: maxFiles !== 1,
  });

  const onUpload = useCallback(async () => {
    setLoading(true);

    const filesWithErrors = errors.map((x) => x.name);
    const filesToUpload =
      filesWithErrors.length > 0
        ? [
            ...files.filter((f) => filesWithErrors.includes(f.name)),
            ...files.filter((f) => !successes.includes(f.name)),
          ]
        : files;

    const responses = await Promise.all(
      filesToUpload.map(async (file) => {
        const filename = path ? `${path}/${file.name}` : file.name;
        try {
          const res = await fetch("/api/storage/upload-url", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ bucket: bucketName, filename, contentType: file.type }),
          });

          if (!res.ok) {
            const err = await res.json();
            return { name: file.name, message: err.error || "Failed to get upload URL", path: undefined };
          }

          const { url, key } = await res.json();

          const uploadRes = await fetch(url, {
            method: "PUT",
            body: file,
            headers: { "Content-Type": file.type },
          });

          if (!uploadRes.ok) {
            return { name: file.name, message: "Upload to storage failed", path: undefined };
          }

          return { name: file.name, message: undefined, path: key };
        } catch (err) {
          return {
            name: file.name,
            message: err instanceof Error ? err.message : "Upload failed",
            path: undefined,
          };
        }
      }),
    );

    const responseErrors = responses.filter((x) => x.message !== undefined);
    setErrors(responseErrors as { name: string; message: string }[]);

    const responseSuccesses = responses.filter((x) => x.message === undefined);
    const newSuccesses = Array.from(new Set([...successes, ...responseSuccesses.map((x) => x.name)]));
    setSuccesses(newSuccesses);

    setLoading(false);

    return {
      successes: responseSuccesses.map((x) => ({ name: x.name, path: x.path })),
      errors: responseErrors as { name: string; message: string }[],
    };
  }, [files, path, bucketName, errors, successes]);

  const reset = useCallback(() => {
    setFiles([]);
    setErrors([]);
    setSuccesses([]);
  }, []);

  // Object URLs created by attachPreview are only released explicitly. Revoke any
  // preview no longer referenced by files (removal, replacement, reset) and the
  // rest on unmount.
  const previewUrlsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const current = new Set(files.map((file) => file.preview).filter((preview): preview is string => !!preview));
    for (const url of previewUrlsRef.current) {
      if (!current.has(url)) {
        URL.revokeObjectURL(url);
      }
    }
    previewUrlsRef.current = current;
  }, [files]);

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) {
        URL.revokeObjectURL(url);
      }
      previewUrlsRef.current = new Set();
    };
  }, []);

  useEffect(() => {
    if (files.length === 0) {
      setErrors([]);
    }

    if (files.length <= maxFiles) {
      let changed = false;
      const newFiles = files.map((file) => {
        if (file.errors.some((e) => e.code === "too-many-files")) {
          file.errors = file.errors.filter((e) => e.code !== "too-many-files");
          changed = true;
        }
        return file;
      });
      if (changed) {
        setFiles(newFiles);
      }
    }
  }, [files.length, maxFiles, files]);

  return {
    files,
    setFiles,
    successes,
    isSuccess,
    loading,
    errors,
    setErrors,
    onUpload,
    reset,
    maxFileSize: maxFileSize,
    maxFiles: maxFiles,
    allowedMimeTypes,
    ...dropzoneProps,
  };
};

export { type FileWithPreview, type UseR2UploadOptions, type UseR2UploadReturn, useR2Upload };
