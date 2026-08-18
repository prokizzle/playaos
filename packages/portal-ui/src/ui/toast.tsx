"use client";

import { createContext, useCallback, useContext, useRef, useState } from "react";

import { slideUp } from "@playaos/ui-kit";
import { AlertCircle, CheckCircle, Info, X, XCircle } from "lucide-react";

type ToastVariant = "error" | "warning" | "success" | "info";

interface Toast {
  id: string;
  message: string;
  variant: ToastVariant;
}

interface ToastContextValue {
  toast: (message: string, variant?: ToastVariant) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const VARIANT_CONFIG: Record<ToastVariant, { className: string; Icon: typeof AlertCircle; duration: number }> = {
  error: { className: "alert-error", Icon: XCircle, duration: 8000 },
  warning: { className: "alert-warning", Icon: AlertCircle, duration: 6000 },
  success: { className: "alert-success", Icon: CheckCircle, duration: 4000 },
  info: { className: "alert-info", Icon: Info, duration: 5000 },
};

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const idCounter = useRef(0);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (message: string, variant: ToastVariant = "error") => {
      const id = `toast-${++idCounter.current}`;
      setToasts((prev) => [...prev, { id, message, variant }]);

      const { duration } = VARIANT_CONFIG[variant];
      setTimeout(() => dismiss(id), duration);
    },
    [dismiss],
  );

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      {toasts.length > 0 && (
        <div className="toast toast-end toast-bottom z-[100] max-w-[calc(100vw-2rem)]">
          {toasts.map((t) => {
            const { className, Icon } = VARIANT_CONFIG[t.variant];
            return (
              <div key={t.id} className={`alert ${className} shadow-lg ${slideUp}`} role="alert">
                <Icon className="h-5 w-5 shrink-0" />
                <span className="text-sm">{t.message}</span>
                <button
                  type="button"
                  className="btn btn-ghost btn-xs"
                  onClick={() => dismiss(t.id)}
                  aria-label="Dismiss"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within <ToastProvider>");
  return ctx;
}
