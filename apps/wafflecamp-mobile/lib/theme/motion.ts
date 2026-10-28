import { AccessibilityInfo } from 'react-native';
import { Easing } from 'react-native-reanimated';

export const motion = {
  stepTransitionMs: 280,
  stepCardMountMs: 240,
  stepCardMountDelayMs: 40,
  disabledBannerMs: 200,
  chipPressMs: 120,
  submitSuccessMs: 600,
  progressBitTweenMs: 200,
  progressBitPulseMs: 600,
  spring: { damping: 18, stiffness: 200, mass: 1 },
  easeOut: Easing.out(Easing.quad),
} as const;

let cachedReduceMotion: boolean | null = null;

export async function isReduceMotionEnabled(): Promise<boolean> {
  if (cachedReduceMotion !== null) return cachedReduceMotion;
  cachedReduceMotion = await AccessibilityInfo.isReduceMotionEnabled();
  return cachedReduceMotion;
}

export function __resetReduceMotionCache(): void {
  cachedReduceMotion = null;
}
