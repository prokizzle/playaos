import type { ComponentType } from "react";

/**
 * A single block instance. Stored as a row in the page's `blocks` jsonb
 * array (PLA-438). `id` is generated client-side and survives reorders;
 * `kind` is the discriminator that maps to a `BlockDef` in the registry.
 */
export interface Block<TKind extends string = string, TProps = Record<string, unknown>> {
  readonly id: string;
  readonly kind: TKind;
  readonly props: TProps;
}

/**
 * The schema for one block kind: how to render it, what its default props
 * look like when newly added, and the human label shown in the "Add block"
 * picker. Sealed at module load via `defineRegistry()`.
 */
export interface BlockDef<TProps = Record<string, unknown>> {
  /** Human label shown in the "Add block" picker. */
  readonly label: string;
  /** The component that renders this block in `live`, `preview`, and
   *  `edit` modes alike. The render output should be identical between
   *  modes — edit chrome is added by overlay, not by swapping the
   *  rendered tree.
   *
   *  Receives the block's `id` alongside `props` so descendant
   *  `<Editable>` calls have a stable `blockId` to dispatch against
   *  without each block having to carry its own id-tracking ref. */
  readonly render: ComponentType<{ id: string; props: TProps }>;
  /** Defaults applied when a new block of this kind is created. */
  readonly defaults: TProps;
}

/**
 * Sealed registry — keys are block kinds, values are `BlockDef`s. Built
 * once at module load via `defineRegistry()`. The freeze is recursive so
 * consumers can't mutate individual `BlockDef` props (e.g.
 * `registry.hero.label = "..."` throws in strict mode). See ADR-009.
 *
 * The inner `BlockDef<any>` is intentional: a registry is heterogeneous
 * over arbitrary prop shapes per kind. Type safety is recovered at the
 * consumer site via `BlockFromRegistry<typeof myRegistry>`, which
 * derives a discriminated union of correctly-typed blocks.
 */
// biome-ignore lint/suspicious/noExplicitAny: registry maps kind→def for arbitrary heterogeneous prop shapes
export type BlockRegistry = Readonly<Record<string, Readonly<BlockDef<any>>>>;

/**
 * Build a sealed registry. Call once at module load with all block defs;
 * the resulting object is recursively (deep) frozen and treated as
 * immutable everywhere downstream (Canvas, Editable, EditModeProvider).
 *
 * Deep-freeze walks BlockDef.defaults too — without this, a consumer
 * could mutate `registry.hero.defaults.title = "..."` and corrupt the
 * defaults applied to every newly-created block of that kind.
 */
// biome-ignore lint/suspicious/noExplicitAny: registry maps kind→def for arbitrary prop shapes
export function defineRegistry<R extends Record<string, BlockDef<any>>>(r: R): Readonly<R> {
  for (const def of Object.values(r)) {
    deepFreeze(def);
  }
  return Object.freeze(r);
}

/**
 * Recursively freeze an object and its enumerable properties. Skips
 * already-frozen values to avoid revisiting cycles, and skips primitives
 * (which are intrinsically immutable anyway).
 */
function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.keys(value)) {
    // biome-ignore lint/suspicious/noExplicitAny: walking arbitrary nested structure
    deepFreeze((value as any)[key]);
  }
  return value;
}

/**
 * Helper for defining a single `BlockDef<TProps>` with full TypeScript
 * inference on `defaults` ↔ `render`'s props parameter.
 *
 * Without this helper, consumers have to write
 * `defineRegistry({ hero: { label, render, defaults } as BlockDef<HeroProps> })`
 * to keep the prop type pinned. With it:
 *
 *     const hero = defineBlock<HeroProps>({ label: "Hero", render: HeroBlock, defaults: { title: "" } });
 *     const registry = defineRegistry({ hero });
 */
export function defineBlock<TProps>(def: BlockDef<TProps>): BlockDef<TProps> {
  return def;
}

/**
 * Discriminated-union type derived from a registry — gives each `kind`
 * the corresponding `BlockDef`'s prop shape. Use this in consumer code
 * to get type-safe `Block` construction:
 *
 *     const myRegistry = defineRegistry({
 *       hero: defineBlock<HeroProps>({ label: "Hero", render: HeroBlock, defaults: { title: "" } }),
 *       cta:  defineBlock<CtaProps>({ label: "CTA", render: CtaBlock, defaults: { href: "" } }),
 *     });
 *     type AnyBlock = BlockFromRegistry<typeof myRegistry>;
 *     // AnyBlock = { id; kind: "hero"; props: HeroProps }
 *     //         | { id; kind: "cta";  props: CtaProps }
 */
// biome-ignore lint/suspicious/noExplicitAny: registry is a heterogeneous union over BlockDef<T>
export type BlockFromRegistry<R extends Record<string, BlockDef<any>>> = {
  [K in keyof R & string]: R[K] extends BlockDef<infer P> ? Block<K, P> : never;
}[keyof R & string];

/**
 * Path to a nested prop on a block. Array-of-segments (Sanity-style) so
 * array indices are first-class and stable `_key` selectors can be added
 * later for reorderable arrays without breaking the contract.
 */
export type Path = ReadonlyArray<string | number>;

/**
 * Patch emitted by `<Editable>` on local change. The provider coalesces
 * these into a single whole-canvas write on a debounce.
 */
export interface BlockPatch {
  readonly blockId: string;
  readonly path: Path;
  /** `set` is the only op for MVP; arrays/inserts ship later. */
  readonly op: "set";
  readonly value: unknown;
}
