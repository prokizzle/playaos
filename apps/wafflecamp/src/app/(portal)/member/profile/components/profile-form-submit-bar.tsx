interface ProfileFormSubmitBarProps {
  error: string | null;
  success: boolean;
  isSubmitting: boolean;
}

export function ProfileFormSubmitBar({ error, success, isSubmitting }: ProfileFormSubmitBarProps): React.ReactElement {
  return (
    <div className="sticky bottom-0 z-10 rounded-xl border border-base-300 bg-base-100 p-4 shadow-lg">
      <div className="flex items-center gap-4">
        <div className="min-w-0 flex-1">
          {error && <p className="truncate text-error text-sm">{error}</p>}
          {success && <p className="text-sm text-success">Profile updated!</p>}
        </div>
        <button type="submit" className="btn btn-primary shrink-0" disabled={isSubmitting}>
          {isSubmitting ? "Saving..." : "Save Profile"}
        </button>
      </div>
    </div>
  );
}
