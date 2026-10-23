/**
 * Root entry so `sanity build` / `sanity deploy` pick up the real schema (not the default empty Studio).
 * Embedded app imports the same module via `@/sanity/sanity.config`.
 */
export { default } from "./src/sanity/sanity.config";
