"use client";

interface FormFeedbackProps {
  error?: string | null;
  success?: boolean;
  successMessage?: string;
}

export function FormFeedback({ error, success, successMessage = "Settings updated" }: FormFeedbackProps) {
  return (
    <>
      {error && (
        <div role="alert" className="alert alert-error text-sm">
          <span>{error}</span>
        </div>
      )}
      {success && (
        <div role="alert" className="alert alert-success text-sm">
          <span>{successMessage}</span>
        </div>
      )}
    </>
  );
}
