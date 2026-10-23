// app/admin/givebutter/form-state.ts
// Types for Givebutter admin forms. Separated from actions.ts because
// "use server" files may only export async functions.

export type Result = { ok: true; reason?: string } | { ok: false; reason: string };
