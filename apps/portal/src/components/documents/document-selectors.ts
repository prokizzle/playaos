import type { Document } from "./types";

const VIDEO_EXTENSIONS = new Set(["mp4", "webm", "ogg", "mov", "m4v"]);

export function isVideoFile(name: string): boolean {
  const ext = name.split(".").pop()?.toLowerCase();
  return !!ext && VIDEO_EXTENSIONS.has(ext);
}

export function selectUnsignedRequired(requiredDocuments: Document[]): Document[] {
  return requiredDocuments.filter((d) => !d.is_signed);
}
