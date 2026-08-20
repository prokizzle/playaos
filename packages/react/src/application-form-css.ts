/**
 * Scoped styles for <ApplicationForm>, held as a module rather than a .css file.
 *
 * Why not a stylesheet: `@playaos/react` is a drop-in — consumers import the component
 * and get styles, with no CSS import and no Tailwind config (PLA-483). tsup delivered
 * that with `injectStyle`; tsdown has no equivalent, and rolldown's built-in CSS
 * handling cannot be bypassed by a `loader` mapping, a `?raw` query, or a `pre` plugin
 * (all three tried). Its `css: { inject: true }` emits a separate dist/style.css and
 * leaves `import "./style.css"` in the output, which throws `Unknown file extension
 * ".css"` under plain Node ESM and silently drops styles for any consumer whose
 * bundler is not configured for CSS.
 *
 * Holding the CSS as a string takes the bundler's CSS pipeline out of the contract:
 * this builds identically under any bundler and needs no loader config. Everything
 * stays namespaced under .playaos-af and theming is still via --paf-* custom
 * properties, exactly as before.
 */
export const applicationFormCss = `
/*
 * Scoped styles for <ApplicationForm> (PLA-483).
 * Everything is namespaced under .playaos-af so the SDK never collides with the
 * host app's styles and needs no Tailwind/DaisyUI config in the consumer.
 * Theming is done through CSS custom properties — override any --paf-* token via
 * the \`theme\` prop (mapped to inline style on the root) or your own CSS.
 */
.playaos-af {
  --paf-primary: #b5402b;
  --paf-primary-contrast: #ffffff;
  --paf-fg: #1c1917;
  --paf-muted: #78716c;
  --paf-bg: #ffffff;
  --paf-surface: #faf7f2;
  --paf-border: #e7e2d9;
  --paf-error: #dc2626;
  --paf-radius: 10px;
  --paf-font: ui-sans-serif, system-ui, -apple-system, "Segoe UI", "Roboto", sans-serif;

  box-sizing: border-box;
  max-width: 640px;
  margin: 0 auto;
  font-family: var(--paf-font);
  color: var(--paf-fg);
  background: var(--paf-bg);
  line-height: 1.5;
}
.playaos-af *,
.playaos-af *::before,
.playaos-af *::after {
  box-sizing: border-box;
}

.playaos-af__progress {
  display: flex;
  gap: 6px;
  margin-bottom: 24px;
}
.playaos-af__progress-step {
  flex: 1;
  height: 4px;
  border-radius: 9999px;
  background: var(--paf-border);
}
.playaos-af__progress-step--done {
  background: var(--paf-primary);
}

.playaos-af__title {
  margin: 0 0 4px;
  font-size: 1.35rem;
  font-weight: 700;
}
.playaos-af__subtitle {
  margin: 0 0 20px;
  color: var(--paf-muted);
  font-size: 0.9rem;
}

.playaos-af__field {
  margin-bottom: 18px;
}
.playaos-af__label {
  display: block;
  margin-bottom: 6px;
  font-weight: 600;
  font-size: 0.9rem;
}
.playaos-af__optional {
  font-weight: 400;
  color: var(--paf-muted);
}
.playaos-af__helper {
  margin: 4px 0 0;
  color: var(--paf-muted);
  font-size: 0.8rem;
}

.playaos-af__input,
.playaos-af__textarea {
  width: 100%;
  padding: 10px 12px;
  font: inherit;
  color: inherit;
  background: var(--paf-surface);
  border: 1px solid var(--paf-border);
  border-radius: var(--paf-radius);
}
.playaos-af__textarea {
  resize: vertical;
  min-height: 72px;
}
.playaos-af__input:focus-visible,
.playaos-af__textarea:focus-visible {
  outline: 2px solid var(--paf-primary);
  outline-offset: 1px;
  border-color: var(--paf-primary);
}
.playaos-af__input--error,
.playaos-af__textarea--error {
  border-color: var(--paf-error);
}

.playaos-af__radio-group {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.playaos-af__radio-group--inline {
  flex-direction: row;
  gap: 20px;
}
.playaos-af__radio,
.playaos-af__checkbox {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  cursor: pointer;
  font-size: 0.9rem;
}
.playaos-af__radio input,
.playaos-af__checkbox input {
  margin-top: 2px;
  accent-color: var(--paf-primary);
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

.playaos-af__grid {
  display: grid;
  gap: 16px;
}
@media (min-width: 480px) {
  .playaos-af__grid--2 {
    grid-template-columns: 1fr 1fr;
  }
}

.playaos-af__error {
  margin: 6px 0 0;
  color: var(--paf-error);
  font-size: 0.8rem;
}
.playaos-af__alert {
  padding: 12px 14px;
  border-radius: var(--paf-radius);
  font-size: 0.85rem;
  background: var(--paf-surface);
  border: 1px solid var(--paf-border);
}
.playaos-af__alert--error {
  background: color-mix(in srgb, var(--paf-error) 8%, transparent);
  border-color: color-mix(in srgb, var(--paf-error) 35%, transparent);
  color: var(--paf-error);
}

.playaos-af__nav {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin-top: 28px;
}
.playaos-af__btn {
  padding: 10px 20px;
  font: inherit;
  font-weight: 600;
  border-radius: var(--paf-radius);
  border: 1px solid transparent;
  cursor: pointer;
}
.playaos-af__btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.playaos-af__btn--primary {
  background: var(--paf-primary);
  color: var(--paf-primary-contrast);
}
.playaos-af__btn--ghost {
  background: transparent;
  color: var(--paf-fg);
  border-color: var(--paf-border);
}

.playaos-af__success {
  text-align: center;
  padding: 40px 20px;
}
.playaos-af__success-title {
  margin: 0 0 8px;
  font-size: 1.4rem;
  font-weight: 700;
}
.playaos-af__success-body {
  margin: 0;
  color: var(--paf-muted);
}
`;
