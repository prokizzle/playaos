// The app's configuration, validated once from the EXPO_PUBLIC_* values (lib/env.ts reads them).
// A missing or malformed value yields `{ ok: false }` so the app can show a setup notice instead of
// crashing. Nothing here is secret: the bundle ships every value to every phone.
import { z } from 'zod';

export interface PublicEnv {
  EXPO_PUBLIC_CAMP_NAME?: string;
  EXPO_PUBLIC_CAMP_ACCENT?: string;
  EXPO_PUBLIC_APP_SCHEME?: string;
  EXPO_PUBLIC_CAMP_SITE_URL?: string;
  EXPO_PUBLIC_PLAYAOS_AUTH_URL?: string;
  EXPO_PUBLIC_PLAYAOS_CLIENT_ID?: string;
}

export interface AppConfig {
  campName: string;
  accent: string;
  scheme: string;
  /** Origin of the camp-site-template deployment that serves /api/app/v1. */
  siteUrl: string;
  /** Origin of the PlayaOS auth app. */
  authUrl: string;
  clientId: string;
  /** `<scheme>://auth/callback`: register this exact URI on the OAuth client. */
  redirectUri: string;
}

export type ConfigResult =
  | { ok: true; config: AppConfig }
  | { ok: false; campName: string; accent: string; problems: string[] };

export const DEFAULT_CAMP_NAME = 'Example Camp';
export const DEFAULT_ACCENT = '#c2410c';
export const DEFAULT_AUTH_URL = 'https://auth.playaos.app';
/** Must match app.config.ts, which registers the scheme with the OS. */
export const DEFAULT_SCHEME = 'examplecamp';

/** Hosts a developer machine or emulator uses; only these may be reached over plain http. */
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '10.0.2.2']);

const blankToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

function origin(label: string) {
  return z.string().transform((raw, ctx) => {
    let url: URL;
    try {
      url = new URL(raw.trim());
    } catch {
      ctx.addIssue({ code: 'custom', message: `${label} must be a URL` });
      return z.NEVER;
    }
    const secure =
      url.protocol === 'https:' || (url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname));
    const bare = !url.username && !url.password && !url.search && !url.hash && url.pathname === '/';
    if (!secure || !bare) {
      ctx.addIssue({
        code: 'custom',
        message: `${label} must be an https origin (http only for localhost)`,
      });
      return z.NEVER;
    }
    return url.origin;
  });
}

const schema = z.object({
  EXPO_PUBLIC_CAMP_NAME: z.preprocess(
    blankToUndefined,
    z.string().trim().max(80).default(DEFAULT_CAMP_NAME),
  ),
  EXPO_PUBLIC_CAMP_ACCENT: z.preprocess(
    blankToUndefined,
    z
      .string()
      .trim()
      .regex(/^#[0-9a-f]{6}$/i, 'EXPO_PUBLIC_CAMP_ACCENT must be a six-digit hex colour')
      .default(DEFAULT_ACCENT),
  ),
  EXPO_PUBLIC_APP_SCHEME: z.preprocess(
    blankToUndefined,
    z
      .string()
      .trim()
      .regex(/^[a-z][a-z0-9+.-]*$/, 'EXPO_PUBLIC_APP_SCHEME must be a lowercase URL scheme')
      .default(DEFAULT_SCHEME),
  ),
  EXPO_PUBLIC_CAMP_SITE_URL: z.preprocess(
    blankToUndefined,
    z
      .string({ error: 'EXPO_PUBLIC_CAMP_SITE_URL is required' })
      .pipe(origin('EXPO_PUBLIC_CAMP_SITE_URL')),
  ),
  EXPO_PUBLIC_PLAYAOS_AUTH_URL: z.preprocess(
    blankToUndefined,
    z.string().default(DEFAULT_AUTH_URL).pipe(origin('EXPO_PUBLIC_PLAYAOS_AUTH_URL')),
  ),
  EXPO_PUBLIC_PLAYAOS_CLIENT_ID: z.preprocess(
    blankToUndefined,
    z.string({ error: 'EXPO_PUBLIC_PLAYAOS_CLIENT_ID is required' }).trim().min(1),
  ),
});

/** Validates the public environment. Branding falls back to Example Camp even when it fails. */
export function readAppConfig(env: PublicEnv): ConfigResult {
  const parsed = schema.safeParse(env);
  if (parsed.success) {
    const data = parsed.data;
    return {
      ok: true,
      config: {
        campName: data.EXPO_PUBLIC_CAMP_NAME,
        accent: data.EXPO_PUBLIC_CAMP_ACCENT,
        scheme: data.EXPO_PUBLIC_APP_SCHEME,
        siteUrl: data.EXPO_PUBLIC_CAMP_SITE_URL,
        authUrl: data.EXPO_PUBLIC_PLAYAOS_AUTH_URL,
        clientId: data.EXPO_PUBLIC_PLAYAOS_CLIENT_ID,
        redirectUri: `${data.EXPO_PUBLIC_APP_SCHEME}://auth/callback`,
      },
    };
  }
  const name = env.EXPO_PUBLIC_CAMP_NAME?.trim();
  const accent = env.EXPO_PUBLIC_CAMP_ACCENT?.trim();
  return {
    ok: false,
    campName: name || DEFAULT_CAMP_NAME,
    accent: accent && /^#[0-9a-f]{6}$/i.test(accent) ? accent : DEFAULT_ACCENT,
    problems: parsed.error.issues.map((issue) => issue.message),
  };
}
