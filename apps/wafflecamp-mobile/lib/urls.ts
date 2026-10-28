const SITE_BASE = 'https://wafflecamp.com';
const APP_BASE = 'https://app.wafflecamp.com';
const MEMBER_BASE = process.env.EXPO_PUBLIC_MEMBER_WEB_BASE_URL || APP_BASE;
const ADMIN_BASE = process.env.EXPO_PUBLIC_ADMIN_BASE_URL || APP_BASE;

export const URLS = {
  /** Public site */
  privacy: `${SITE_BASE}/privacy`,
  terms: `${SITE_BASE}/terms`,

  /** Admin portal */
  adminBase: ADMIN_BASE,
  adminCheckout: (widgetId: string): string =>
    `${ADMIN_BASE}/checkout?widget=${encodeURIComponent(widgetId)}`,

  /** Member website uses its own origin, independent of admin checkout configuration. */
  memberDeleteAccount: `${MEMBER_BASE.replace(/\/$/, '')}/delete-account`,
  memberPayDues: `${MEMBER_BASE.replace(/\/$/, '')}/member/pay-dues`,

  /** Authenticated app */
  applyReferral: (referralCode: string): string =>
    `${APP_BASE}/apply?ref=${encodeURIComponent(referralCode)}`,

  /** Community */
  whatsappGroup: 'https://chat.whatsapp.com/wafflesandhouse',
  packingListSpreadsheet:
    'https://docs.google.com/spreadsheets/u/0/d/1t2KvCRFsTvoLiFeo9ewsCgPUFzfgo0Re3AgDq05AdlU/pub',

  /** Static origins the checkout WebView may load (Givebutter + wafflecamp domains). */
  givebutterOrigins: [
    SITE_BASE,
    'https://preview.wafflecamp.com',
    'https://givebutter.com',
    'https://app.givebutter.com',
  ] as const,
} as const;
