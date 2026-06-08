export interface InlineErrorProps {
  id: string;
  message: string;
}

/** Shared inline error primitive — used by ActionButton and any form-level feedback. */
export function InlineError({ id, message }: InlineErrorProps) {
  return (
    <span id={id} role="alert">
      {message}
    </span>
  );
}
