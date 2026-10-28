export interface CancellableIdleTask {
  cancel: () => void;
}

/** Schedule non-urgent work without using React Native's deprecated InteractionManager. */
export function scheduleIdleTask(callback: () => void): CancellableIdleTask {
  if (typeof globalThis.requestIdleCallback === 'function') {
    const id = globalThis.requestIdleCallback(callback);
    return {
      cancel: () => {
        globalThis.cancelIdleCallback?.(id);
      },
    };
  }

  const id = setTimeout(callback, 0);
  return { cancel: () => clearTimeout(id) };
}
