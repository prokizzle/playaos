// Camp configuration, read from the environment on every request and validated here. Nothing is
// read at module load, so `next build` succeeds without any variable set; a page that needs a
// missing value renders <ConfigureNotice> naming it instead of crashing.
import { z } from "zod";

export type Env = Readonly<Record<string, string | undefined>>;

/** A check result that names the variables still to set when it fails. */
export type ConfigResult<T> = { ok: true; config: T } | { ok: false; missing: string[] };

export interface SiteConfig {
  campName: string;
  campSlug: string;
  /** Six-digit hex colour. */
  accent: string;
  /** Public origin of this site, no trailing slash. */
  siteUrl: string;
}

export interface ApiConfig {
  apiUrl: string;
  apiKey: string;
}

export interface AuthConfig {
  authUrl: string;
  clientId: string;
  /** Present only for a confidential OAuth client. */
  clientSecret?: string;
  sessionSecret: string;
  redirectUri: string;
}

export const SITE_DEFAULTS: SiteConfig = {
  campName: "Example Camp",
  campSlug: "example-camp",
  accent: "#c2410c",
  siteUrl: "http://localhost:3400",
};

const DEFAULT_API_URL = "https://api.playaos.app";
const DEFAULT_AUTH_URL = "https://auth.playaos.app";
const MIN_SESSION_SECRET = 32;

/** https anywhere; plain http only on a loopback host for local development. No credentials or path. */
export function parseOrigin(raw: string | undefined): string | null {
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const loopback = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) return null;
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/") return null;
  return url.origin;
}

const value = (env: Env, name: string): string | undefined => {
  const raw = env[name]?.trim();
  return raw ? raw : undefined;
};

const slugSchema = z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/);
const accentSchema = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const nameSchema = z.string().min(1).max(80);

/** Branding never fails: an unset or invalid value falls back to the Example Camp default. */
export function readSiteConfig(env: Env = process.env): SiteConfig {
  const pick = (schema: z.ZodType<string>, raw: string | undefined, fallback: string) => {
    const parsed = schema.safeParse(raw);
    return parsed.success ? parsed.data : fallback;
  };
  return {
    campName: pick(nameSchema, value(env, "NEXT_PUBLIC_CAMP_NAME"), SITE_DEFAULTS.campName),
    campSlug: pick(slugSchema, value(env, "NEXT_PUBLIC_CAMP_SLUG"), SITE_DEFAULTS.campSlug),
    accent: pick(accentSchema, value(env, "NEXT_PUBLIC_CAMP_ACCENT"), SITE_DEFAULTS.accent),
    siteUrl: parseOrigin(value(env, "NEXT_PUBLIC_SITE_URL")) ?? SITE_DEFAULTS.siteUrl,
  };
}

/** Org API access. The key is server only; `lib/playaos.ts` is the only reader. */
export function readApiConfig(env: Env = process.env): ConfigResult<ApiConfig> {
  const rawUrl = value(env, "PLAYAOS_API_URL");
  const apiUrl = rawUrl === undefined ? DEFAULT_API_URL : parseOrigin(rawUrl);
  const apiKey = value(env, "PLAYAOS_API_KEY");
  const missing = [...(apiUrl ? [] : ["PLAYAOS_API_URL"]), ...(apiKey ? [] : ["PLAYAOS_API_KEY"])];
  if (!apiUrl || !apiKey) return { ok: false, missing };
  return { ok: true, config: { apiUrl, apiKey } };
}

/** The browser-safe camp key for the embedded apply form, or null when unset. */
export function readCampKey(env: Env = process.env): string | null {
  return value(env, "NEXT_PUBLIC_PLAYAOS_CAMP_KEY") ?? null;
}

/** Member sign-in through the PlayaOS authorization server (OAuth 2.1 with PKCE). */
export function readAuthConfig(env: Env = process.env): ConfigResult<AuthConfig> {
  const rawAuth = value(env, "NEXT_PUBLIC_PLAYAOS_AUTH_URL");
  const authUrl = rawAuth === undefined ? DEFAULT_AUTH_URL : parseOrigin(rawAuth);
  const siteUrl = parseOrigin(value(env, "NEXT_PUBLIC_SITE_URL"));
  const clientId = value(env, "PLAYAOS_OAUTH_CLIENT_ID");
  const sessionSecret = value(env, "SESSION_SECRET");
  const missing = [
    ...(authUrl ? [] : ["NEXT_PUBLIC_PLAYAOS_AUTH_URL"]),
    ...(siteUrl ? [] : ["NEXT_PUBLIC_SITE_URL"]),
    ...(clientId ? [] : ["PLAYAOS_OAUTH_CLIENT_ID"]),
    ...(sessionSecret && sessionSecret.length >= MIN_SESSION_SECRET ? [] : ["SESSION_SECRET"]),
  ];
  if (!authUrl || !siteUrl || !clientId || !sessionSecret || missing.length > 0) return { ok: false, missing };
  const clientSecret = value(env, "PLAYAOS_OAUTH_CLIENT_SECRET");
  return {
    ok: true,
    config: {
      authUrl,
      clientId,
      ...(clientSecret ? { clientSecret } : {}),
      sessionSecret,
      redirectUri: `${siteUrl}/auth/callback`,
    },
  };
}

/** Black or white, whichever reads better on `accent` (WCAG relative luminance). */
export function accentContent(accent: string): "#000000" | "#ffffff" {
  const channels = [1, 3, 5].map((offset) => {
    const channel = Number.parseInt(accent.slice(offset, offset + 2), 16) / 255;
    return channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  // Contrast against black beats contrast against white above this luminance.
  return luminance > 0.179 ? "#000000" : "#ffffff";
}
