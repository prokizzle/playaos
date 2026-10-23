"use client";

import { useCallback, useRef, useState } from "react";

import { saveLessonsLearned } from "../../active-year/actions";

interface LessonsLearnedFieldProps {
  year: number;
  initialText: string;
}

export function LessonsLearnedField({ year, initialText }: LessonsLearnedFieldProps) {
  const [text, setText] = useState(initialText);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const debounceRef = useRef<ReturnType<typeof setTimeout>>(null);

  const handleChange = useCallback(
    (value: string) => {
      setText(value);
      setSaveStatus("idle");
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(async () => {
        setSaveStatus("saving");
        const result = await saveLessonsLearned(year, value);
        setSaveStatus(result.success ? "saved" : "idle");
      }, 1000);
    },
    [year],
  );

  return (
    <div className="mt-4">
      <div className="mb-1 flex items-center justify-between">
        <label className="font-medium text-base-content/70 text-sm" htmlFor={`lessons-${year}`}>
          Notes
        </label>
        {saveStatus === "saving" && <span className="text-base-content/40 text-xs">Saving...</span>}
        {saveStatus === "saved" && <span className="text-success text-xs">Saved</span>}
      </div>
      <textarea
        id={`lessons-${year}`}
        className="textarea textarea-bordered w-full bg-base-200"
        rows={5}
        placeholder="What went well? What would you change?"
        value={text}
        onChange={(e) => handleChange(e.target.value)}
      />
    </div>
  );
}
