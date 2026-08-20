/**
 * Inject the component stylesheet at runtime.
 *
 * `@playaos/react` is a drop-in: consumers import the component and get styles, with
 * no CSS import and no Tailwind config (PLA-483). tsup delivered that via its
 * `injectStyle` option; tsdown has no equivalent — `css: { inject: true }` emits a
 * separate stylesheet and leaves an `import "./style.css"` in the output, which throws
 * `Unknown file extension ".css"` under plain Node ESM and silently drops the styles
 * for any consumer whose bundler is not set up for CSS.
 *
 * So the stylesheet lives in application-form-css.ts as a plain string and is injected
 * here instead — explicit, testable, and independent of the bundler's CSS pipeline.
 * (A `loader: { ".css": "text" }` mapping, a `?raw` query and a `pre` plugin were all
 * tried first; rolldown's built-in CSS handling takes precedence over each.)
 */
export function injectStyle(css: string, key: string): void {
  // No document under SSR (Next server components) and none in a plain Node test run.
  if (typeof document === "undefined") return;
  // Defensive: callers pass a string constant today, but an empty stylesheet would
  // otherwise append a useless <style> element.
  if (!css) return;
  if (document.getElementById(key)) return;

  const el = document.createElement("style");
  el.id = key;
  el.textContent = css;
  document.head.appendChild(el);
}
