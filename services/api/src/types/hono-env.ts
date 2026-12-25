// Hono Variables augmentation — single source of truth for c.set/c.get keys
// used across the API service. The `export {}` makes this file a module so
// the `declare module "hono"` block AUGMENTS hono's actual types rather than
// replacing them — a script-style .d.ts would clobber the real module
// declaration entirely.
//
// This is a `.ts` (not `.d.ts`) so other files can do `import "../types/hono-env"`
// at runtime to guarantee the augmentation is loaded when the module is evaluated;
// `.d.ts` files can't be runtime-imported and tsc only auto-loads ambient types
// from packages declared in `compilerOptions.types`.

import type { SupabaseVerifyResult } from "@playa-os/auth";
import type { ApiKeyContext } from "@playa-os/db";

import type { MemberContext } from "../middleware/member-auth";

declare module "hono" {
  interface ContextVariableMap {
    requestId: string;
    apiKey: ApiKeyContext;
    // Optional on purpose: memberAuth() only sets this when X-PlayaOS-Member-Token
    // is present, and routers on plain withApiKey() never run it at all. Typing
    // it as always-present would let handlers read it directly and get undefined
    // at runtime; optional forces them through getMember()/requireMember().
    member?: MemberContext;
    // Set by rateLimitByKey after the first count for this request (PLA-1207).
    // v1 sub-routers mount at "/" with use("*"), so without this flag every
    // preceding router's rate-limit middleware would increment again.
    rateLimitApplied?: boolean;
    // Set by rateLimitByKey when it verified X-PlayaOS-Member-Token to pick the
    // member's bucket; memberAuth reuses it for the same token instead of
    // verifying twice.
    memberTokenVerification?: { token: string; result: SupabaseVerifyResult };
  }
}
