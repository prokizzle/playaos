import { create } from 'zustand';

type ToastVariant = 'success' | 'error' | 'info' | 'warning';

interface ToastState {
  visible: boolean;
  message: string;
  preset: ToastVariant;
  /** Show a toast notification */
  showToast: (variant: ToastVariant, message: string) => void;
  /** Dismiss the toast */
  dismiss: () => void;
}

export const useToastStore = create<ToastState>((set) => ({
  visible: false,
  message: '',
  preset: 'info',
  showToast: (variant, message) => set({ visible: true, message, preset: variant }),
  dismiss: () => set({ visible: false }),
}));
