### Burning Man API reads use @prokizzle/playa-data (ADR-140, ADR-118)

`packages/shared/src/playa.ts` now wraps `@prokizzle/playa-data`: the same functions, error class and messages, with the client (size limit, validation, uid/year checks) and the stale-on-error cache moved to the library. Behaviour is unchanged; the existing `playa.test.ts` passes without edits. The cache is rebuilt if `BURNING_MAN_API_KEY` changes. `@playaos/mcp` bundles the library, so its published package still has no runtime dependencies.
