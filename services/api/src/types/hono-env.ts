// Hono Variables augmentation — single source of truth for c.set/c.get keys
// used across the API service. The `export {}` makes this file a module so
// the `declare module "hono"` block AUGMENTS hono's actual types rather than
// replacing them — a script-style .d.ts would clobber the real module
// declaration entirely.
//
// This is a `.ts` (not `.d.ts`) so other files can do `import "../types/hono-env.js"`
// at runtime to guarantee the augmentation is loaded when the module is evaluated;
// `.d.ts` files can't be runtime-imported and tsc only auto-loads ambient types
// from packages declared in `compilerOptions.types`.

import type { ApiKeyContext } from "@playa-os/db";

declare module "hono" {
  interface ContextVariableMap {
    requestId: string;
    apiKey: ApiKeyContext;
  }
}
