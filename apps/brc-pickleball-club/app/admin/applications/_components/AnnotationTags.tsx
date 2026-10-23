"use client";

import { useActionState, useState, useTransition } from "react";
import { BRC_TRIAGE_TAGS } from "@/lib/playaos/annotation-tags";
import { setAnnotationTags, type SetTagsState } from "../annotation-actions";

const INITIAL: SetTagsState = { status: "idle" };

export function AnnotationTags({
  applicationId,
  active,
}: {
  applicationId: string;
  active: string[];
}) {
  const [state, action] = useActionState(setAnnotationTags, INITIAL);
  // Local tag set so rapid toggles before the server revalidate (which updates
  // `active`) don't revert each other.
  const [currentTags, setCurrentTags] = useState<string[]>(active);
  const [, startTransition] = useTransition();

  // Sync back to server state on re-render following revalidatePath.
  if (
    currentTags.length !== active.length ||
    active.some((t) => !currentTags.includes(t))
  ) {
    startTransition(() => setCurrentTags(active));
  }

  function toggle(tag: string) {
    const next = currentTags.includes(tag)
      ? currentTags.filter((t) => t !== tag)
      : [...currentTags, tag];
    setCurrentTags(next);
    const fd = new FormData();
    fd.set("applicationId", applicationId);
    fd.set("tags", next.join(","));
    startTransition(() => action(fd));
  }

  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {BRC_TRIAGE_TAGS.map((tag) => {
          const on = currentTags.includes(tag);
          return (
            <button
              key={tag}
              type="button"
              onClick={() => toggle(tag)}
              className={`rounded-full px-2.5 py-0.5 text-xs font-medium transition
                ${on ? "bg-court text-cream" : "bg-court/10 text-court/70 hover:bg-court/20"}`}
            >
              {tag.replace(/-/g, " ")}
            </button>
          );
        })}
      </div>
      {state.status === "error" && (
        <p className="mt-2 text-sm text-error">{state.reason}</p>
      )}
    </div>
  );
}
