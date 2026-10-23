import path from "node:path";

export const OUTPUT_ROOT = path.resolve("artifacts/demo-videos");
export const RECORDINGS_DIR = path.join(OUTPUT_ROOT, "recordings");
export const ASSETS_DIR = path.join(OUTPUT_ROOT, "assets");
export const COMPOSITES_DIR = path.join(OUTPUT_ROOT, "composites");

export const fileForFlow = (directory: string, flowId: string, extension: string): string =>
  path.join(directory, `${flowId}.${extension}`);
