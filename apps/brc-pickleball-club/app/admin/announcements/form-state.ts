// app/admin/announcements/form-state.ts
// Types for the announcements form. Separated from actions.ts because
// "use server" files may only export async functions.

export type AnnounceResult =
  | { status: "idle" }
  | { status: "success"; sent: number; dryRun: boolean; recipients: { name: string | null; email: string }[] }
  | { status: "partial"; sent: number; total: number }
  | { status: "unconfirmed" }
  | { status: "error"; reason: string };
