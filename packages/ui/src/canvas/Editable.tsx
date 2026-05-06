"use client";

import { type ChangeEvent, useId } from "react";

import type { Path } from "./block-registry";
import { useEditMode } from "./EditModeProvider";

interface EditableTextProps {
  readonly kind: "text";
  readonly blockId: string;
  readonly path: Path;
  readonly value: string;
  /** Optional className applied to both live `<span>` and edit `<input>`
   *  so brand styling rides on a single hook. */
  readonly className?: string;
}

interface EditableImageProps {
  readonly kind: "image";
  readonly blockId: string;
  readonly path: Path;
  readonly value: { src: string; alt: string };
  readonly className?: string;
}

export type EditableProps = EditableTextProps | EditableImageProps;

/**
 * Mode-aware field wrapper. In `live` / `preview` it renders the value
 * (span with text / img with src+alt); in `edit` it swaps to a native
 * input bound to the EditModeProvider's dispatch. Brand styling is the
 * consumer's responsibility — pass `className`.
 *
 * Throws if used outside `<EditModeProvider>` (via `useEditMode()`).
 */
export function Editable(props: EditableProps): React.JSX.Element {
  const { mode, dispatch } = useEditMode();

  if (mode !== "edit") {
    return <EditableLive {...props} />;
  }

  switch (props.kind) {
    case "text":
      return <EditableTextInput {...props} dispatch={dispatch} />;
    case "image":
      return <EditableImageInput {...props} dispatch={dispatch} />;
  }
}

function EditableLive(props: EditableProps): React.JSX.Element {
  switch (props.kind) {
    case "text":
      return <span className={props.className}>{props.value}</span>;
    case "image":
      // biome-ignore lint/performance/noImgElement: headless @playaos/ui can't depend on next/image — kit ships into Astro too
      return <img className={props.className} src={props.value.src} alt={props.value.alt} />;
  }
}

interface DispatchProp {
  dispatch: ReturnType<typeof useEditMode>["dispatch"];
}

// Inner components take the variant props minus the `kind` discriminator —
// the parent's switch already narrowed by kind, so the inner signatures
// don't need (and don't read) it.
type TextInputProps = Omit<EditableTextProps, "kind"> & DispatchProp;
type ImageInputProps = Omit<EditableImageProps, "kind"> & DispatchProp;

function EditableTextInput({ blockId, path, value, className, dispatch }: TextInputProps): React.JSX.Element {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="playaos-editable-label">
        Edit text
      </label>
      <input
        id={id}
        type="text"
        className={className}
        value={value}
        onChange={(e: ChangeEvent<HTMLInputElement>) => dispatch({ blockId, path, op: "set", value: e.target.value })}
      />
    </>
  );
}

function EditableImageInput({ blockId, path, value, className, dispatch }: ImageInputProps): React.JSX.Element {
  const srcId = useId();
  const altId = useId();
  return (
    <div className={className}>
      {/* biome-ignore lint/performance/noImgElement: same reason as live render — headless tier */}
      <img src={value.src} alt={value.alt} />
      <label htmlFor={srcId} className="playaos-editable-label">
        Image URL
      </label>
      <input
        id={srcId}
        type="url"
        value={value.src}
        onChange={(e) => dispatch({ blockId, path, op: "set", value: { ...value, src: e.target.value } })}
        placeholder="https://…"
      />
      <label htmlFor={altId} className="playaos-editable-label">
        Image alt text
      </label>
      <input
        id={altId}
        type="text"
        value={value.alt}
        onChange={(e) => dispatch({ blockId, path, op: "set", value: { ...value, alt: e.target.value } })}
        placeholder="Alt text"
      />
    </div>
  );
}
