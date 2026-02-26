export const APPLY_STEP1_BLOCK_NAMES = { contact: "apply_step1_contact" } as const;

export interface ApplyStep1Blok {
  _uid: string;
  component: string;
  _editable?: string;
  [key: string]: unknown;
}

export interface ApplyStep1Story {
  id: number;
  content: { sections?: ApplyStep1Blok[]; [key: string]: unknown };
}

export const APPLY_STEP1_DEFAULTS = {
  contact: {
    header_emoji: "\u{1F4CB}",
    title: "Let's start with your info",
    subtitle: "We just need a few basics to get started",
    first_name_label: "First Name",
    last_name_label: "Last Name",
    email_label: "Email",
    email_helper: "This is the email you used to sign in",
    phone_label: "Phone",
    phone_placeholder: "(555) 123-4567",
    birthday_label: "Birthday",
    birthday_helper: "So we can give you a birthday shout-out!",
    hometown_label: "Where are you from?",
    hometown_placeholder: "e.g., Los Angeles, CA",
    socials_label: "Social Media",
    socials_placeholder: "Instagram, Twitter/X, TikTok, etc.",
  },
} as const;

export function blokText(blok: ApplyStep1Blok, field: string, fallback: string): string {
  const val = blok[field];
  if (typeof val === "string" && val.trim()) return val.trim();
  return fallback;
}
