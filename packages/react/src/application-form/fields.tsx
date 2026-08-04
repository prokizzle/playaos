"use client";

import { type JSX, type ReactNode, useId } from "react";

export function TextField(props: {
  id: string;
  label: ReactNode;
  type?: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder?: string;
  helper?: string;
}): JSX.Element {
  const fieldId = `${useId()}-${props.id}`;
  return (
    <div className="playaos-af__field">
      <label className="playaos-af__label" htmlFor={fieldId}>
        {props.label}
      </label>
      <input
        id={fieldId}
        type={props.type ?? "text"}
        className={`playaos-af__input${props.error ? " playaos-af__input--error" : ""}`}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.helper && <p className="playaos-af__helper">{props.helper}</p>}
      {props.error && <p className="playaos-af__error">{props.error}</p>}
    </div>
  );
}

export function TextAreaField(props: {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  placeholder?: string;
  helper?: string;
  rows?: number;
}): JSX.Element {
  const fieldId = `${useId()}-${props.id}`;
  return (
    <div className="playaos-af__field">
      <label className="playaos-af__label" htmlFor={fieldId}>
        {props.label}
      </label>
      <textarea
        id={fieldId}
        rows={props.rows ?? 3}
        className={`playaos-af__textarea${props.error ? " playaos-af__textarea--error" : ""}`}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(e) => props.onChange(e.target.value)}
      />
      {props.helper && <p className="playaos-af__helper">{props.helper}</p>}
      {props.error && <p className="playaos-af__error">{props.error}</p>}
    </div>
  );
}

export function RadioGroup<T extends string>(props: {
  name: string;
  label: ReactNode;
  options: { value: T; label: string }[];
  value: T | "";
  onChange: (v: T) => void;
  error?: string;
  inline?: boolean;
}): JSX.Element {
  const groupName = `${useId()}-${props.name}`;
  return (
    <fieldset className="playaos-af__field">
      <legend className="playaos-af__label">{props.label}</legend>
      <div className={`playaos-af__radio-group${props.inline ? " playaos-af__radio-group--inline" : ""}`}>
        {props.options.map((opt) => (
          <label className="playaos-af__radio" key={opt.value}>
            <input
              type="radio"
              name={groupName}
              checked={props.value === opt.value}
              onChange={() => props.onChange(opt.value)}
            />
            <span>{opt.label}</span>
          </label>
        ))}
      </div>
      {props.error && <p className="playaos-af__error">{props.error}</p>}
    </fieldset>
  );
}
