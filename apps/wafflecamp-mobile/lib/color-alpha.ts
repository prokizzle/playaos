/**
 * Appends alpha to `rgb(r, g, b)` strings as `rgba(..., a)` for React Native styles.
 * Hex-suffix patterns like `rgb(...)1a` are invalid in RN.
 */
export function rgbWithAlpha(rgb: string, alpha: number): string {
  const m = /^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i.exec(rgb.trim());
  if (!m) {
    return rgb;
  }
  const [, r, g, b] = m;
  const a = Math.min(1, Math.max(0, alpha));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** Convert two-digit hex opacity (e.g. `1a`) to 0–1 alpha. */
export function hexByteOpacity(hexByte: string): number {
  if (!/^[0-9a-fA-F]{2}$/.test(hexByte)) {
    throw new TypeError('hexByteOpacity expects exactly two hex characters');
  }
  const n = Number.parseInt(hexByte, 16);
  const opacity = n / 255;
  return Math.max(0, Math.min(1, opacity));
}
