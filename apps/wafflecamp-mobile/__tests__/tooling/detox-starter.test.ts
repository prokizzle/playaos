import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

type NativeWait = (matcher: string, timeout: number) => Promise<void>;

function loadSmokeTest(request: NativeWait): () => Promise<void> {
  let body: (() => Promise<void>) | undefined;
  const source = readFileSync('e2e/starter.test.js', 'utf8');
  runInNewContext(source, {
    describe: (_name: string, define: () => void) => define(),
    beforeAll: () => {},
    it: (_name: string, test: () => Promise<void>) => { body = test; },
    by: { text: (value: string) => `text:${value}`, id: (value: string) => `id:${value}` },
    element: (matcher: string) => matcher,
    waitFor: (matcher: string) => ({ toBeVisible: () => ({ withTimeout: (timeout: number) => request(matcher, timeout) }) }),
  });
  if (!body) throw new Error('Smoke test was not registered');
  return body;
}

it('stops after the welcome screen without issuing a concurrent member-shell wait', async () => {
  const request = vi.fn<NativeWait>().mockResolvedValue(undefined);
  await loadSmokeTest(request)();
  expect(request.mock.calls.map(([matcher]) => matcher)).toEqual(['text:Apply to Camp']);
});

it('starts the member-shell wait only after the welcome wait has failed', async () => {
  const welcome = Promise.withResolvers<void>();
  const request = vi.fn<NativeWait>().mockReturnValueOnce(welcome.promise).mockResolvedValue(undefined);
  const running = loadSmokeTest(request)();
  const callsWhileWelcomePending = request.mock.calls.length;
  welcome.reject(new Error('Welcome screen not present'));
  await running;
  expect(callsWhileWelcomePending).toBe(1);
  expect(request.mock.calls.map(([matcher]) => matcher)).toEqual(['text:Apply to Camp', 'id:member-shell-root']);
});

it('fails when neither supported landing screen appears', async () => {
  const shellFailure = new Error('Member shell not present');
  const request = vi.fn<NativeWait>()
    .mockRejectedValueOnce(new Error('Welcome screen not present'))
    .mockRejectedValueOnce(shellFailure);
  await expect(loadSmokeTest(request)()).rejects.toBe(shellFailure);
});
