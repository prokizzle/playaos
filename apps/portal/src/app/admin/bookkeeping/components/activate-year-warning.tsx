interface ActivateYearWarningProps {
  year: number;
  importUnverified: boolean;
}

/** What making a year active does, for the confirmation on Bookkeeping and on Camp Years. */
export function ActivateYearWarning({ year, importUnverified }: ActivateYearWarningProps) {
  return (
    <div className="space-y-2 py-4 text-base-content/70">
      <p>
        Payments, Dues, Budget and Vendors will use {year}. Its event is published only if it already has dates and a
        timezone. A year cannot go back to planning.
      </p>
      {importUnverified && (
        <p>
          {year} was imported and is not verified yet. You can use it now, but you cannot close it until a platform
          admin verifies the import.
        </p>
      )}
    </div>
  );
}
