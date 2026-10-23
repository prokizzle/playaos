// app/schedule/[token]/form-state.ts
// Types for the public booking form. Separated from actions.ts because
// "use server" files may only export async functions.

export type BookResult =
  | { ok: true; reason?: string }
  | { ok: false; reason: string };
