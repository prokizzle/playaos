const AUTH_POPUP_ORIGIN = "https://auth.playaos.app";
const AUTH_POPUP_URL = `${AUTH_POPUP_ORIGIN}/embed/authorize`;

export const PLAYAOS_AUTH_POPUP_ORIGIN = AUTH_POPUP_ORIGIN;
export const AUTH_POPUP_WIDTH = 480;
export const AUTH_POPUP_HEIGHT = 640;
export const AUTH_MESSAGE_TIMEOUT_MS = 120_000;

export function buildAuthPopupUrl(campKey: string, callerOrigin: string): string {
  return `${AUTH_POPUP_URL}?camp_key=${encodeURIComponent(campKey)}&origin=${encodeURIComponent(callerOrigin)}`;
}

export function buildAuthPopupFeatures(screenSize: { width: number; height: number }): string {
  return `popup,width=${AUTH_POPUP_WIDTH},height=${AUTH_POPUP_HEIGHT},left=${(screenSize.width - AUTH_POPUP_WIDTH) / 2},top=${(screenSize.height - AUTH_POPUP_HEIGHT) / 2}`;
}
