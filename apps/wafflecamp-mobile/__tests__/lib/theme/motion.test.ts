import { AccessibilityInfo } from 'react-native';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { __resetReduceMotionCache, isReduceMotionEnabled, motion } from '@/lib/theme/motion';

describe('motion', () => {
  beforeEach(() => __resetReduceMotionCache());

  it('exposes documented timing constants', () => {
    expect(motion.stepTransitionMs).toBe(280);
    expect(motion.stepCardMountMs).toBe(240);
    expect(motion.disabledBannerMs).toBe(200);
    expect(motion.submitSuccessMs).toBe(600);
  });
  it('exposes spring config', () => {
    expect(motion.spring.damping).toBe(18);
    expect(motion.spring.stiffness).toBe(200);
    expect(motion.spring.mass).toBe(1);
  });
  it('exposes easeOut from Reanimated', () => {
    expect(motion.easeOut).toBeDefined();
  });
  it('isReduceMotionEnabled reads AccessibilityInfo on first call', async () => {
    const spy = vi.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    const result = await isReduceMotionEnabled();
    expect(result).toBe(true);
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
  it('isReduceMotionEnabled caches the result on subsequent calls', async () => {
    const spy = vi.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await isReduceMotionEnabled();
    await isReduceMotionEnabled();
    await isReduceMotionEnabled();
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
  it('__resetReduceMotionCache forces a fresh read', async () => {
    const spy = vi.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
    await isReduceMotionEnabled();
    __resetReduceMotionCache();
    await isReduceMotionEnabled();
    expect(spy).toHaveBeenCalledTimes(2);
    spy.mockRestore();
  });
});
