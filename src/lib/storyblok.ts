/**
 * @deprecated Storyblok has been replaced by Sanity. This stub exists so that
 * lib/storyblok/* modules can still be loaded for type re-exports. Do not call
 * getStoryblokApi() in new code; use Sanity client and sanity/* modules instead.
 */
export const getStoryblokApi = (): never => {
  throw new Error("Storyblok API is deprecated; use Sanity (lib/sanity) instead.");
};
