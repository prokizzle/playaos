// Mock expo-splash-screen for vitest — no-op stubs
import { vi } from 'vitest';
export const preventAutoHideAsync = vi.fn().mockResolvedValue(undefined);
export const hideAsync = vi.fn().mockResolvedValue(undefined);
