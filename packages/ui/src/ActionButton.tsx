"use client";

import { type ReactNode, useActionState, useCallback, useId, useRef } from "react";

import { Button } from "./Button";
import { ConfirmDialog } from "./ConfirmDialog";
import { InlineError } from "./InlineError";

export interface ActionButtonParams {
  [key: string]: string | number | boolean | string[] | null | undefined;
}

export interface ActionButtonState {
  ok: boolean;
  reason?: string;
}

export interface ActionButtonProps {
  /** Server action to call on submit */
  action: (payload: FormData) => void | Promise<void>;
  /** Hidden form fields injected into the form */
  params?: ActionButtonParams;
  /** Confirmation message shown before submitting */
  confirm?: string;
  /** Called when the server action succeeds */
  onSuccess?: () => void;
  /** Called when the server action returns an error */
  onError?: (reason: string) => void;
  /** Render prop: receives pending state, returns the button label */
  children: (state: { pending: boolean }) => ReactNode;
  /** Visual variant passed through to Button */
  variant?: "primary" | "secondary" | "ghost" | "outline" | "error" | "warning" | "info" | "success";
  size?: "xs" | "sm" | "md" | "lg";
  disabled?: boolean;
  className?: string;
}

/**
 * Server-action button with pending, error, and success state management.
 *
 * Wraps `useActionState` internally so callers only provide the action and
 * the render prop — no form wiring, no hidden inputs, no manual state mgmt.
 */
export function ActionButton({
  action,
  params,
  confirm: confirmMessage,
  onSuccess,
  onError,
  children,
  variant,
  size,
  disabled,
  className,
}: ActionButtonProps) {
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const confirmRef = useRef<HTMLDialogElement>(null);

  const [state, formAction, pending] = useActionState<ActionButtonState, FormData>(
    async (_prev, formData) => {
      try {
        await action(formData);
        onSuccess?.();
        return { ok: true };
      } catch (err) {
        const reason = err instanceof Error ? err.message : "Action failed";
        onError?.(reason);
        return { ok: false, reason };
      }
    },
    { ok: false },
  );

  const handleClick = useCallback(
    (e: React.MouseEvent) => {
      if (confirmMessage) {
        e.preventDefault();
        confirmRef.current?.showModal();
      }
    },
    [confirmMessage],
  );

  const label = children({ pending });

  const handleConfirm = useCallback(() => {
    formRef.current?.requestSubmit();
  }, []);

  return (
    <>
      <form ref={formRef} action={formAction} className={className}>
        {params &&
          Object.entries(params).flatMap(([key, value]) => {
            if (value == null) return <input key={key} type="hidden" name={key} value="" />;
            if (Array.isArray(value)) {
              return value.map((v, vi) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: stable hidden inputs, never reordered
                <input key={`${key}-${vi}-${v}`} type="hidden" name={key} value={String(v)} />
              ));
            }
            return <input key={key} type="hidden" name={key} value={String(value)} />;
          })}
        <Button
          type="submit"
          variant={variant}
          size={size}
          loading={pending}
          disabled={disabled || pending}
          loadingLabel={label}
          onClick={handleClick}
          aria-describedby={state.reason ? `${id}-error` : undefined}
        >
          {label}
        </Button>
      </form>

      {confirmMessage && <ConfirmDialog ref={confirmRef} id={id} message={confirmMessage} onConfirm={handleConfirm} />}

      {state.reason && <InlineError id={`${id}-error`} message={state.reason} />}
    </>
  );
}
