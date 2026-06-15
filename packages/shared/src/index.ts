// @playa-os/shared — error classes, Result<T> type, Zod validators, constants
// Code will be extracted from src/lib/ in a later phase.

export * from "./app-icons";
export * from "./domain";
export * from "./errors";
export * from "./feature-flags";
export * from "./shifts";
// storage is not exported from the barrel — import directly from "@playa-os/shared/storage"
// to avoid eagerly executing the module (and crashing if S3 env vars are missing).
export * from "./types";
