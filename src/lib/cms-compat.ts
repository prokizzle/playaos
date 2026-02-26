/**
 * Compatibility shim for block props previously provided by @storyblok/react.
 * Used by apply and pay-dues blocks; no Storyblok dependency.
 */

export type SbBlokData = {
  _uid?: string;
  [key: string]: unknown;
};

/** No-op: previously added data attributes for Storyblok Visual Editor. */
export const storyblokEditable = () => ({});
