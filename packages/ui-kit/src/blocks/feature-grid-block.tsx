import { defineBlock, Editable, useEditMode } from "@playaos/ui-default";
import { z } from "zod";

import { Card } from "../card.js";

const featureSchema = z.object({
  /** Stable id — survives reorder + remove. Generated client-side via
   *  crypto.randomUUID() on add; seeded statically in defaults. */
  id: z.string(),
  icon: z.string().optional(),
  title: z.string(),
  body: z.string(),
});

export const featureGridBlockSchema = z.object({
  heading: z.string().optional(),
  features: z.array(featureSchema),
});

export type FeatureGridBlockProps = z.infer<typeof featureGridBlockSchema>;
type Feature = z.infer<typeof featureSchema>;

export const featureGridBlockDefaults: FeatureGridBlockProps = {
  // heading is optional and undefined-by-default so a fresh block has
  // no empty `<h2>` band; the editor surface adds it when the consumer
  // sets a heading.
  features: [
    { id: "feat-default-1", title: "Feature one", body: "Describe the first feature." },
    { id: "feat-default-2", title: "Feature two", body: "Describe the second feature." },
    { id: "feat-default-3", title: "Feature three", body: "Describe the third feature." },
  ],
};

// Monotonic counter for the rare environment that strips
// `crypto.randomUUID`. Module-scoped so collisions are bounded across
// the lifetime of the loaded module — feature ids are non-secret React
// reconciliation keys, not security tokens, so a deterministic counter
// is the correct primitive (avoids the pseudorandom security hotspot
// SonarCloud flags on Math.random).
let fallbackCounter = 0;

function newFeatureId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  fallbackCounter += 1;
  return `feat-${Date.now().toString(36)}-${fallbackCounter}`;
}

function FeatureGridBlockRender({
  id,
  props,
}: Readonly<{ id: string; props: FeatureGridBlockProps }>): React.JSX.Element {
  const { mode, dispatch } = useEditMode();
  const isEdit = mode === "edit";

  // Array mutations dispatch a whole-array set on `features`. We don't
  // need granular ops because the BlockPatch contract is set-only —
  // and at typical feature counts (3–8) a fresh array per mutation is
  // negligible cost.
  const setFeatures = (next: ReadonlyArray<Feature>) =>
    dispatch({ blockId: id, path: ["features"], op: "set", value: next });

  const addFeature = () =>
    setFeatures([...props.features, { id: newFeatureId(), icon: "", title: "New feature", body: "Description." }]);

  const removeFeature = (index: number) => setFeatures(props.features.filter((_, i) => i !== index));

  const moveFeature = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= props.features.length) return;
    const next = [...props.features];
    const [item] = next.splice(index, 1);
    if (item) next.splice(target, 0, item);
    setFeatures(next);
  };

  return (
    <section className="py-12">
      <div className="container mx-auto px-4">
        {props.heading !== undefined && (
          <h2 className="mb-8 text-center font-semibold text-3xl">
            <Editable kind="text" blockId={id} path={["heading"]} value={props.heading ?? ""} />
          </h2>
        )}
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {props.features.map((feature, index) => (
            <Card
              key={feature.id}
              title={<Editable kind="text" blockId={id} path={["features", index, "title"]} value={feature.title} />}
            >
              <p className="text-base-content/70">
                <Editable kind="text" blockId={id} path={["features", index, "body"]} value={feature.body} />
              </p>
              {isEdit && (
                <div className="mt-2 flex gap-2 text-sm">
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => moveFeature(index, -1)}
                    disabled={index === 0}
                    aria-label={`Move feature ${index + 1} up`}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs"
                    onClick={() => moveFeature(index, 1)}
                    disabled={index === props.features.length - 1}
                    aria-label={`Move feature ${index + 1} down`}
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs text-error"
                    onClick={() => removeFeature(index)}
                    aria-label={`Remove feature ${index + 1}`}
                  >
                    Remove
                  </button>
                </div>
              )}
            </Card>
          ))}
        </div>
        {isEdit && (
          <div className="mt-6 text-center">
            <button type="button" className="btn btn-ghost btn-sm" onClick={addFeature}>
              + Add feature
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * Drop-in feature grid. Each feature renders as a kit `<Card>`. In edit
 * mode every feature gets up/down/remove controls inline + the section
 * gets an "Add feature" button below the grid.
 *
 * No DnD this phase — up/down arrow buttons cover reordering at a
 * fraction of the bundle cost (the `dnd-kit` peer is ~25kB; arrows are
 * ~0kB). DnD can layer in a follow-up if the editor surface needs it.
 */
export const featureGridBlock = defineBlock<FeatureGridBlockProps>({
  label: "Feature grid",
  render: FeatureGridBlockRender,
  defaults: featureGridBlockDefaults,
});
