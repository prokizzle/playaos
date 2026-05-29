"use client";

import { useEffect, useRef, useState } from "react";

import { HexColorInput, HexColorPicker } from "react-colorful";

interface ColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  id?: string;
}

const HEX_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function isValidHex(value: string): boolean {
  return HEX_PATTERN.test(value);
}

export function ColorPicker({ value, onChange, id }: ColorPickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointer = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", handlePointer);
    document.addEventListener("keydown", handleKey);
    return () => {
      document.removeEventListener("mousedown", handlePointer);
      document.removeEventListener("keydown", handleKey);
    };
  }, [open]);

  const valid = isValidHex(value);

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        id={id}
        onClick={() => setOpen((prev) => !prev)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="Choose color"
        className="btn btn-outline justify-start gap-3 normal-case"
      >
        <span
          className={`h-5 w-5 rounded border border-base-300 ${valid ? "" : "bg-base-300"}`}
          // A user-chosen color is dynamic and cannot map to a Tailwind class; inline style is required.
          style={valid ? { backgroundColor: value } : undefined}
        />
        <span className="font-mono text-sm">{value || "#______"}</span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Color picker"
          className="absolute z-50 mt-2 flex flex-col gap-3 rounded-box border border-base-300 bg-base-100 p-3 shadow-lg"
        >
          <HexColorPicker color={valid ? value : "#000000"} onChange={onChange} />
          <HexColorInput
            color={value}
            onChange={onChange}
            prefixed
            className="input input-bordered input-sm w-full font-mono"
          />
        </div>
      )}
    </div>
  );
}
