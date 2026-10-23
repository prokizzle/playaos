const PLATFORM_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
  discord: "Discord",
  signal: "Signal",
};

export const getPlatformLabel = (platform: string): string => {
  return PLATFORM_LABELS[platform] || platform;
};

export const shouldSendPaymentNudgePush = (pushUserId: string | null | undefined): pushUserId is string =>
  Boolean(pushUserId);

export const deriveFirstName = (fullName: string | null | undefined, fallback: string): string =>
  fullName?.trim().split(/\s+/)[0] || fallback;

export const formatCurrencyAmount = (amount: number): string => amount.toFixed(2);
