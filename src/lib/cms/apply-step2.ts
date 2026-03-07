export const APPLY_STEP2_BLOCK_NAMES = { connection: "apply_step2_connection" } as const;

export interface ApplyStep2Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

export interface ApplyStep2Story {
  id: number;
  content: { sections?: ApplyStep2Blok[]; [key: string]: unknown };
}

export const APPLY_STEP2_DEFAULTS = {
  connection: {
    header_emoji: "\u{1F517}",
    title: "Your connection to us",
    subtitle: "Tell us how you found us",
    how_heard_label: "How did you hear about us?",
    how_heard_placeholder: "Tell us how you found out about the camp...",
    burning_man_before_label: "Have you been to Burning Man before?",
    burning_man_before_yes: "Yes",
    burning_man_before_no: "No",
    burning_man_years_label: "Which years have you attended?",
    burning_man_years_placeholder: "e.g., 2019, 2022, 2023",
    first_timer_message: "Welcome! We love first-timers. Our camp will help you prepare for your first burn.",
  },
} as const;

export function blokText(blok: ApplyStep2Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
