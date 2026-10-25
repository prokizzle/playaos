"use client";

import { useId, useRef, useState } from "react";
import { useAdminRecordAction } from "@playaos/ui";
import { loadMemberProfile, saveMemberYearJoined } from "../../actions";

type YearJoinedProps = { initialYear: number | null; subjectKey: string };

export function YearJoinedControl(props: YearJoinedProps) {
  return <YearJoinedField key={props.subjectKey} {...props} />;
}

function YearJoinedField({ initialYear, subjectKey }: YearJoinedProps) {
  const [value, setValue] = useState(initialYear === null ? "" : String(initialYear));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirmedValue, setConfirmedValue] = useState<string | null>(null);
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const acknowledged = useRef<number | null | undefined>(undefined);
  const id = useId();
  const control = useAdminRecordAction({
    ownerKey: subjectKey,
    reload: async () => {
      const result = await loadMemberProfile();
      if (!result.ok) throw new Error(result.reason);
      const actual = result.value.profile.yearJoined;
      const actualValue = actual === null ? "" : String(actual);
      const hasAcknowledgement = acknowledged.current !== undefined;
      const matchesAcknowledgement = hasAcknowledgement && actual === acknowledged.current;
      setConfirmedValue(matchesAcknowledgement ? actualValue : null);
      setChangedElsewhere(hasAcknowledgement && !matchesAcknowledgement);
      setValue(actualValue);
      acknowledged.current = undefined;
    },
  });
  function save() {
    if (control.busy || control.needsReload) return;
    const expected = value === "" ? null : Number(value);
    if (expected !== null && (!Number.isInteger(expected) || expected < 2000 || expected > 9999)) {
      setValidationError("Enter a year from 2000 to 9999, or leave it blank.");
      return;
    }
    setValidationError(null);
    setConfirmedValue(null);
    setChangedElsewhere(false);
    void control.execute(async () => {
      const result = await saveMemberYearJoined(expected);
      if (!result.ok) return { ok: false, error: result.reason };
      acknowledged.current = expected;
      return { ok: true };
    });
  }
  const error = validationError ?? control.error;
  return (
    <section className="card border border-base-300 bg-base-100">
      <form
        className="card-body"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label className="font-medium" htmlFor={id}>
          Year joined
        </label>
        <input
          id={id}
          type="number"
          min={2000}
          max={9999}
          value={value}
          disabled={control.busy || control.needsReload}
          onChange={(event) => {
            setValue(event.target.value);
            setConfirmedValue(null);
            setChangedElsewhere(false);
          }}
          className="input input-bordered w-full max-w-xs"
        />
        {error && (
          <p role="alert" className="text-error text-sm">
            {error}
          </p>
        )}
        {control.saved && !control.needsReload && confirmedValue !== null && value === confirmedValue && (
          <p role="status">Year joined saved.</p>
        )}
        {changedElsewhere && !control.needsReload && (
          <p role="status">Year joined changed elsewhere. The latest saved value has been loaded.</p>
        )}
        <button type="submit" className="btn btn-primary btn-sm" disabled={control.busy || control.needsReload}>
          {control.busy ? "Saving…" : "Save year joined"}
        </button>
        {control.needsReload && (
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={control.busy}
            onClick={() => {
              void control.retryRead();
            }}
          >
            Retry loading year joined
          </button>
        )}
      </form>
    </section>
  );
}
