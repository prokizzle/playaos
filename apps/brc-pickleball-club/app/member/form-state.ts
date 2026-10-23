// app/member/form-state.ts
// Types + initial states for member form components. Separated from
// actions.ts because "use server" files may only export async functions.

export type UpdateProfileState =
  | { status: "idle" }
  | { status: "success" }
  | { status: "error"; reason: string };

export type PayDuesResult =
  | { ok: true; provider: "givebutter" | "crowded"; url: string; modalSupported: boolean }
  | { ok: false; reason: string };

export type ShiftResult =
  | { ok: true; signupId?: string; waitlisted?: boolean; reason?: string }
  | { ok: false; reason: string };
