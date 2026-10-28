import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useUIStore } from '@/stores/ui-store';

describe('useUIStore', () => {
  beforeEach(() => {
    useUIStore.getState().reset();
  });

  describe('toasts', () => {
    it('starts with empty toast queue', () => {
      expect(useUIStore.getState().toasts).toEqual([]);
    });

    it('addToast adds a toast with auto-generated id', () => {
      useUIStore.getState().addToast({ message: 'Success!', variant: 'success' });
      const toasts = useUIStore.getState().toasts;
      expect(toasts).toHaveLength(1);
      expect(toasts[0].message).toBe('Success!');
      expect(toasts[0].variant).toBe('success');
      expect(toasts[0].id).toBeDefined();
    });

    it('addToast supports all variants', () => {
      const variants = ['success', 'error', 'warning', 'info'] as const;
      for (const variant of variants) {
        useUIStore.getState().addToast({ message: `test`, variant });
      }
      expect(useUIStore.getState().toasts).toHaveLength(4);
    });

    it('dismissToast removes a toast by id', () => {
      useUIStore.getState().addToast({ message: 'Temp', variant: 'info' });
      const id = useUIStore.getState().toasts[0].id;
      useUIStore.getState().dismissToast(id);
      expect(useUIStore.getState().toasts).toEqual([]);
    });

    it('dismissToast with unknown id does nothing', () => {
      useUIStore.getState().addToast({ message: 'Keep', variant: 'info' });
      useUIStore.getState().dismissToast('nonexistent');
      expect(useUIStore.getState().toasts).toHaveLength(1);
    });
  });

  describe('bottom sheet', () => {
    it('starts with sheet closed', () => {
      expect(useUIStore.getState().sheet).toBeNull();
    });

    it('openSheet sets sheet content', () => {
      useUIStore.getState().openSheet({ id: 'picker', title: 'Choose' });
      expect(useUIStore.getState().sheet).toEqual({ id: 'picker', title: 'Choose' });
    });

    it('closeSheet clears sheet', () => {
      useUIStore.getState().openSheet({ id: 'picker', title: 'Choose' });
      useUIStore.getState().closeSheet();
      expect(useUIStore.getState().sheet).toBeNull();
    });
  });

  describe('loading', () => {
    it('starts with globalLoading false', () => {
      expect(useUIStore.getState().globalLoading).toBe(false);
    });

    it('setGlobalLoading toggles loading state', () => {
      useUIStore.getState().setGlobalLoading(true);
      expect(useUIStore.getState().globalLoading).toBe(true);
      useUIStore.getState().setGlobalLoading(false);
      expect(useUIStore.getState().globalLoading).toBe(false);
    });
  });

  describe('reset', () => {
    it('clears all state', () => {
      useUIStore.getState().addToast({ message: 'Toast', variant: 'info' });
      useUIStore.getState().openSheet({ id: 's', title: 'S' });
      useUIStore.getState().setGlobalLoading(true);
      useUIStore.getState().reset();
      expect(useUIStore.getState().toasts).toEqual([]);
      expect(useUIStore.getState().sheet).toBeNull();
      expect(useUIStore.getState().globalLoading).toBe(false);
    });
  });
});
