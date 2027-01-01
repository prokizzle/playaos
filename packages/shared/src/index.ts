// @playa-os/shared — leaf platform primitives (ADR-065).
// Camp domain logic lives in @playa-os/portal-data; do not grow this barrel into a second portal-data.

export * from "./app-icons";
export * from "./domain";
export * from "./errors";
export * from "./feature-flags";
export * from "./org-name";
export * from "./shifts";
// storage is not exported from the barrel — import directly from "@playa-os/shared/storage"
// to avoid eagerly executing the module (and crashing if S3 env vars are missing).
export * from "./types";
