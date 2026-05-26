import { defineBlock, Editable } from "@playaos/ui-default";
import { z } from "zod";

import { Button } from "../button.js";
import { safeHref } from "../lib/safe-href.js";

const ctaLinkSchema = z.object({
  label: z.string(),
  href: z.string(),
});

export const ctaBlockSchema = z.object({
  headline: z.string(),
  body: z.string().optional(),
  cta: ctaLinkSchema,
});

export type CTABlockProps = z.infer<typeof ctaBlockSchema>;

export const ctaBlockDefaults: CTABlockProps = {
  headline: "Ready to get started?",
  // body is optional and undefined-by-default so a fresh CTA band has
  // no empty supporting paragraph between the headline and the button.
  cta: { label: "Get started", href: "#" },
};

function CTABlockRender({ id, props }: Readonly<{ id: string; props: CTABlockProps }>): React.JSX.Element {
  return (
    <section className="bg-primary py-12 text-primary-content">
      <div className="container mx-auto px-4 text-center">
        <h2 className="font-bold text-3xl">
          <Editable kind="text" blockId={id} path={["headline"]} value={props.headline} />
        </h2>
        {props.body !== undefined && (
          <p className="mx-auto mt-3 max-w-xl text-primary-content/85">
            <Editable kind="text" blockId={id} path={["body"]} value={props.body ?? ""} />
          </p>
        )}
        {props.cta.label && props.cta.href.trim() && (
          <div className="mt-6">
            <Button asChild variant="secondary">
              <a href={safeHref(props.cta.href)}>{props.cta.label}</a>
            </Button>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Drop-in CTA band. Full-width section with primary brand color, an
 * editable headline + optional body, and a single CTA anchor styled as
 * a button. Mirrors the pre-existing `apps/marketing/src/components/CTA.astro`
 * shape so a marketing page that previously rendered the Astro version
 * can swap to this block without visual drift.
 *
 * `cta.label`/`cta.href` are not yet inline-editable — see HeroBlock for
 * the same caveat (deferred to `<Editable kind="link">`).
 */
export const ctaBlock = defineBlock<CTABlockProps>({
  label: "CTA band",
  render: CTABlockRender,
  defaults: ctaBlockDefaults,
});
