import { describe, it, expect, beforeEach } from 'vitest';
import { useToastStore } from '@/stores/toast-store';

describe('useToastStore', () => {
  beforeEach(() => {
    useToastStore.setState({ visible: false, message: '', preset: 'info' });
  });

  it('starts with invisible state', () => {
    const state = useToastStore.getState();
    expect(state.visible).toBe(false);
    expect(state.message).toBe('');
  });

  it('showToast sets visible, message, and correct preset for success', () => {
    useToastStore.getState().showToast('success', 'Saved!');
    const state = useToastStore.getState();
    expect(state.visible).toBe(true);
    expect(state.message).toBe('Saved!');
    expect(state.preset).toBe('success');
  });

  it('showToast sets correct preset for error', () => {
    useToastStore.getState().showToast('error', 'Failed!');
    const state = useToastStore.getState();
    expect(state.visible).toBe(true);
    expect(state.message).toBe('Failed!');
    expect(state.preset).toBe('error');
  });

  it('showToast sets correct preset for info', () => {
    useToastStore.getState().showToast('info', 'Info message');
    expect(useToastStore.getState().visible).toBe(true);
    expect(useToastStore.getState().message).toBe('Info message');
    expect(useToastStore.getState().preset).toBe('info');
  });

  it('showToast sets correct preset for warning', () => {
    useToastStore.getState().showToast('warning', 'Warning!');
    expect(useToastStore.getState().visible).toBe(true);
    expect(useToastStore.getState().message).toBe('Warning!');
    expect(useToastStore.getState().preset).toBe('warning');
  });

  it('dismiss sets visible to false', () => {
    useToastStore.getState().showToast('success', 'Test');
    expect(useToastStore.getState().visible).toBe(true);
    useToastStore.getState().dismiss();
    expect(useToastStore.getState().visible).toBe(false);
  });
});
