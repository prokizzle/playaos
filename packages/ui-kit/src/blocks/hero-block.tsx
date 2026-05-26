import { defineBlock, Editable } from "@playaos/ui-default";
import { z } from "zod";

import { Button } from "../button.js";
import { safeHref } from "../lib/safe-href.js";

const ctaSchema = z.object({
  label: z.string(),
  href: z.string(),
});

export const heroBlockSchema = z.object({
  eyebrow: z.string().optional(),
  title: z.string(),
  subtitle: z.string().optional(),
  primaryCta: ctaSchema.optional(),
  secondaryCta: ctaSchema.optional(),
});

export type HeroBlockProps = z.infer<typeof heroBlockSchema>;

export const heroBlockDefaults: HeroBlockProps = {
  // Optional fields default to undefined so the corresponding markup
  // (eyebrow `<p>`, subtitle `<p>`, primary/secondary CTAs) is omitted
  // entirely on a fresh block. The editor surface (PLA-442) toggles
  // optional fields ON via a "show eyebrow" toggle that sets them to "".
  title: "Welcome",
};

// Render an anchor only when both label AND href carry content. An
// empty href would otherwise produce <a href=""> which navigates to
// the same page on click — a config bug we'd rather hide than render.
function hasCta(cta: { label: string; href: string } | undefined): cta is { label: string; href: string } {
  return Boolean(cta?.label && cta.href.trim());
}

function HeroBlockRender({ id, props }: Readonly<{ id: string; props: HeroBlockProps }>): React.JSX.Element {
  return (
    <section className="hero bg-base-200 py-16">
      <div className="hero-content text-center">
        <div className="max-w-2xl">
          {props.eyebrow !== undefined && (
            <p className="mb-2 font-medium text-primary text-sm uppercase tracking-wide">
              <Editable kind="text" blockId={id} path={["eyebrow"]} value={props.eyebrow ?? ""} />
            </p>
          )}
          <h1 className="font-bold text-4xl md:text-5xl">
            <Editable kind="text" blockId={id} path={["title"]} value={props.title} />
          </h1>
          {props.subtitle !== undefined && (
            <p className="mt-4 text-base-content/70 text-lg">
              <Editable kind="text" blockId={id} path={["subtitle"]} value={props.subtitle ?? ""} />
            </p>
          )}
          {(hasCta(props.primaryCta) || hasCta(props.secondaryCta)) && (
            <div className="mt-6 flex flex-wrap justify-center gap-3">
              {hasCta(props.primaryCta) && (
                <Button asChild variant="primary">
                  <a href={safeHref(props.primaryCta.href)}>{props.primaryCta.label}</a>
                </Button>
              )}
              {hasCta(props.secondaryCta) && (
                <Button asChild variant="ghost">
                  <a href={safeHref(props.secondaryCta.href)}>{props.secondaryCta.label}</a>
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

/**
 * Drop-in hero block for marketing + portal pages. Composes
 * `<Editable kind="text">` for the eyebrow/title/subtitle slots; CTAs
 * render as DaisyUI-styled anchors so they navigate as links rather
 * than fire button click handlers.
 *
 * CTA `label`/`href` are not yet editable inline — that lands when we
 * ship `<Editable kind="link">` (deferred along with `richtext`). For
 * now they ship via block defaults at page-create time and edit via the
 * editor surface (PLA-442) configuration UI.
 */
export const heroBlock = defineBlock<HeroBlockProps>({
  label: "Hero",
  render: HeroBlockRender,
  defaults: heroBlockDefaults,
});
