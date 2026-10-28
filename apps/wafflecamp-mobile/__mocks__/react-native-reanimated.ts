// Minimal Reanimated mock for vitest/jsdom. Real module touches native specs
// (NativeReanimatedModule) that aren't available without TurboModules.

export const Easing = {
  out: (fn: unknown) => fn,
  in: (fn: unknown) => fn,
  inOut: (fn: unknown) => fn,
  quad: 'quad',
  cubic: 'cubic',
  linear: 'linear',
  bezier: () => 'bezier',
};

export const FadeIn = { duration: () => FadeIn, delay: () => FadeIn };
export const FadeOut = { duration: () => FadeOut, delay: () => FadeOut };
export const SlideInRight = { duration: () => SlideInRight, delay: () => SlideInRight };
export const SlideOutLeft = { duration: () => SlideOutLeft, delay: () => SlideOutLeft };

export function useSharedValue<T>(initial: T) {
  return { value: initial };
}

export function useAnimatedStyle(fn: () => unknown) {
  return fn();
}

export function withTiming<T>(value: T) {
  return value;
}

export function withSpring<T>(value: T) {
  return value;
}

export function withDelay<T>(_delay: number, value: T) {
  return value;
}

export function runOnJS<T extends (...args: unknown[]) => unknown>(fn: T) {
  return fn;
}

const Animated = {
  View: 'Animated.View',
  Text: 'Animated.Text',
  ScrollView: 'Animated.ScrollView',
  Image: 'Animated.Image',
  createAnimatedComponent: (c: unknown) => c,
};

export default Animated;
