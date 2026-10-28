import type { Href } from 'expo-router';

/** App scheme from `app.json` (`expo.scheme`). */
export const MEMBER_APP_SCHEME = 'wafflecamp';

/** Bottom shell container (SafeArea + nav). */
export const MEMBER_SHELL_ROOT_TEST_ID = 'member-shell-root';

/** Bottom nav tab keys match React Navigation `route.key` in `app/(member)/index.tsx`. */
export const MEMBER_TAB_TEST_IDS = {
  home: 'member-shell-tab-home',
  directory: 'member-shell-tab-directory',
  calendar: 'member-shell-tab-calendar',
  camp: 'member-shell-tab-camp',
} as const;

/** One root per tab scene for Maestro / Detox visibility checks. */
export const MEMBER_SCENE_TEST_IDS = {
  home: 'member-shell-scene-home',
  directory: 'member-shell-scene-directory',
  plan: 'member-shell-scene-plan',
  camp: 'member-shell-scene-camp',
} as const;

/** Canonical `tab` query values for `/(member)?tab=…` (aligned with `TAB_PARAM_BY_INDEX`). */
export type MemberShellTabQuery = 'home' | 'directory' | 'plan' | 'camp';

const TAB_ALIASES: Record<string, MemberShellTabQuery> = {
  home: 'home',
  directory: 'directory',
  crew: 'directory',
  calendar: 'plan',
  plan: 'plan',
  camp: 'camp',
  burn: 'camp',
};

export function normalizeMemberShellTabQuery(
  raw: string | undefined,
): MemberShellTabQuery | undefined {
  if (!raw) return undefined;
  return TAB_ALIASES[raw.trim().toLowerCase()];
}

/** Expo Router href with typed `tab` search param. */
export function memberShellHref(tab: MemberShellTabQuery): Href {
  return { pathname: '/(member)', params: { tab } };
}

/** Universal link / custom-scheme URL for simctl, Maestro `openLink`, or Notes.app. */
export function memberShellDeepLink(tab: MemberShellTabQuery): string {
  const q = encodeURIComponent(tab);
  return `${MEMBER_APP_SCHEME}:///(member)?tab=${q}`;
}
