"use client";

import { useActionState } from "react";
import { setAnnotationScore, type SetScoreState } from "../annotation-actions";

const INITIAL: SetScoreState = { status: "idle" };
const RANGE = [1, 2, 3, 4, 5] as const;

export function AnnotationScore({
  applicationId,
  myScore,
  otherScores,
}: {
  applicationId: string;
  myScore: number | null;
  otherScores: { adminId: string; name: string; value: number }[];
}) {
  const [state, action] = useActionState(setAnnotationScore, INITIAL);

  const allScores = [
    ...(myScore !== null ? [{ adminId: "_me", name: "You", value: myScore }] : []),
    ...otherScores,
  ];
  const avg =
    allScores.length > 0
      ? (allScores.reduce((a, s) => a + s.value, 0) / allScores.length).toFixed(1)
      : null;

  return (
    <div>
      <form action={action} className="flex items-center gap-2">
        <input type="hidden" name="applicationId" value={applicationId} />
        <span className="text-xs font-medium text-court/50">Fit</span>
        {RANGE.map((v) => {
          const active = myScore === v;
          return (
            <button
              key={v}
              type="submit"
              name="value"
              value={v}
              className={`h-7 w-7 rounded-full text-xs font-medium transition
                ${active ? "bg-court text-cream" : "bg-court/10 text-court/70 hover:bg-court/20"}`}
              title={`Score ${v}`}
            >
              {v}
            </button>
          );
        })}
      </form>

      {allScores.length > 0 && (
        <p className="mt-1 text-xs text-court/50">
          {allScores.map((s) => (
            <span key={s.adminId} className="mr-3">
              {s.name}: <span className="font-medium text-court/70">{s.value}</span>
            </span>
          ))}
          {avg && (
            <span className="font-medium text-court">avg {avg}</span>
          )}
        </p>
      )}

      {state.status === "error" && (
        <p className="mt-1 text-xs text-error">{state.reason}</p>
      )}
    </div>
  );
}
