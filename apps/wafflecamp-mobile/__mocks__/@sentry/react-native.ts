// Mock @sentry/react-native for vitest — avoids pulling in real react-native
const noop = () => {};

export const init = noop;
export const captureException = noop;
export const captureMessage = noop;
export const addBreadcrumb = noop;
export const setUser = noop;
export const setTag = noop;
export const setExtra = noop;
export const withScope = (cb: (scope: any) => void) => cb({ setExtra: noop, setTag: noop });
export const startSpan = noop;
export const wrap = (component: any) => component;

export default {
  init,
  captureException,
  captureMessage,
  addBreadcrumb,
  setUser,
  setTag,
  setExtra,
  withScope,
  startSpan,
  wrap,
};
