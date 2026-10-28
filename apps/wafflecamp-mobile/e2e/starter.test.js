/* global describe, beforeAll, it, device, element, by, waitFor */
/**
 * Smoke: app launches to welcome (fresh install) or member shell (session).
 * Requires `ios/` from `pnpm exec expo prebuild --platform ios`, then `pnpm run detox:build:ios`.
 */
describe('App launch', () => {
  beforeAll(async () => {
    await device.launchApp({ newInstance: true });
  });

  it('shows welcome or member shell', async () => {
    try {
      await waitFor(element(by.text('Apply to Camp')))
        .toBeVisible()
        .withTimeout(15000);
    } catch {
      await waitFor(element(by.id('member-shell-root')))
        .toBeVisible()
        .withTimeout(15000);
    }
  });
});
