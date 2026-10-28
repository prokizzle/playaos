import { create } from 'zustand';

export type ToastVariant = 'success' | 'error' | 'warning' | 'info';

export interface Toast {
  id: string;
  message: string;
  variant: ToastVariant;
}

export interface SheetConfig {
  id: string;
  title?: string;
}

interface UIState {
  toasts: Toast[];
  sheet: SheetConfig | null;
  globalLoading: boolean;

  addToast: (toast: Omit<Toast, 'id'>) => void;
  dismissToast: (id: string) => void;
  openSheet: (config: SheetConfig) => void;
  closeSheet: () => void;
  setGlobalLoading: (loading: boolean) => void;
  reset: () => void;
}

let toastCounter = 0;

const initialState = {
  toasts: [] as Toast[],
  sheet: null as SheetConfig | null,
  globalLoading: false,
};

export const useUIStore = create<UIState>((set) => ({
  ...initialState,

  addToast: (toast) => {
    const id = `toast-${++toastCounter}`;
    set((state) => ({
      toasts: [...state.toasts, { ...toast, id }],
    }));
  },

  dismissToast: (id) =>
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    })),

  openSheet: (config) => set({ sheet: config }),
  closeSheet: () => set({ sheet: null }),
  setGlobalLoading: (globalLoading) => set({ globalLoading }),
  reset: () => set(initialState),
}));
