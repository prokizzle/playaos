/* global describe, beforeAll, it, device, element, by, waitFor */
/**
 * Member shell: deep links and bottom-nav `testID`s.
 * Requires an authenticated session on the simulator (member shell loads after launch).
 * Run: `npm run detox:test:ios:member-shell` after `npm run detox:build:ios` and signing in once.
 *
 * Deep link shape matches `memberShellDeepLink()` in `constants/member-shell-automation.ts`.
 */
const memberShellDeepLink = (tab) => `wafflecamp:///(member)?tab=${tab}`;
const SHELL_IDS = {
  root: 'member-shell-root',
  sceneDirectory: 'member-shell-scene-directory',
  scenePlan: 'member-shell-scene-plan',
  tabCamp: 'member-shell-tab-camp',
  sceneCamp: 'member-shell-scene-camp',
};

describe('Member shell', () => {
  beforeAll(async () => {
    await device.launchApp({ newInstance: true });
    try {
      await waitFor(element(by.id(SHELL_IDS.root)))
        .toBeVisible()
        .withTimeout(30000);
    } catch {
      throw new Error(
        'Member shell Detox specs need an authenticated session. Sign in on the simulator once, then re-run. Smoke-only CI uses `npm run detox:test:ios:smoke`.',
      );
    }
  });

  it('opens directory tab via deep link', async () => {
    await device.openURL({ url: memberShellDeepLink('directory') });
    await waitFor(element(by.id(SHELL_IDS.sceneDirectory)))
      .toBeVisible()
      .withTimeout(15000);
  });

  it('opens plan tab via deep link', async () => {
    await device.openURL({ url: memberShellDeepLink('plan') });
    await waitFor(element(by.id(SHELL_IDS.scenePlan)))
      .toBeVisible()
      .withTimeout(15000);
  });

  it('switches to camp tab via bottom navigation', async () => {
    await element(by.id(SHELL_IDS.tabCamp)).tap();
    await waitFor(element(by.id(SHELL_IDS.sceneCamp)))
      .toBeVisible()
      .withTimeout(10000);
  });
});
