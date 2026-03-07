# Visual Editing (Vercel Toolbar + Sanity)

The landing page and other Sanity-backed content are editable via **Vercel Visual Editing**: click elements on a preview (or in local dev) to open the matching field in Sanity Studio.

## How it works

1. **Content Source Maps (stega)** – The Sanity client is configured with `stega` so that, on Vercel preview deployments and in local development, query results include encoded metadata linking each value to its document/field in Sanity.
2. **Vercel Toolbar** – On Vercel preview deployments the toolbar is injected automatically. Locally, the toolbar is added when `NODE_ENV === "development"` (see `@/components/vercel-toolbar`).
3. **Edit Mode** – In the Vercel Toolbar, open the menu and choose **Edit Mode**. Editable elements (e.g. landing title, subtitle, perks) show a link; click to open that field in Sanity Studio.

## Setup

### 1. Sanity CORS (first time only)

The first time you use Visual Editing on a **new preview URL** (e.g. a new Vercel preview deployment), you may be prompted to allow that origin in Sanity:

1. In [Sanity Manage](https://www.sanity.io/manage), open your project.
2. Go to **API** → **CORS origins**.
3. Add the preview URL (e.g. `https://your-app-xxx.vercel.app`) and allow credentials if needed.

See [Sanity CORS](https://www.sanity.io/docs/cli-reference/cors-in-cli) for details.

### 2. Environment variables

- **`NEXT_PUBLIC_SANITY_STUDIO_URL`** – Used to build “Edit in Sanity Studio” links. Use a relative path if Studio is embedded (e.g. `/studio`) or the full URL if Studio is hosted elsewhere (e.g. `https://your-project.sanity.studio`).
- **`NEXT_PUBLIC_SANITY_PROJECT_ID`** and **`NEXT_PUBLIC_SANITY_DATASET`** – Required for the Sanity client (already used elsewhere).

### 3. Local development

1. Link the repo to a Vercel project: `vercel link` (requires [Vercel CLI](https://vercel.com/docs/cli)).
2. Run `pnpm dev` and open the app (e.g. `http://localhost:3000`).
3. The Vercel Toolbar should appear; use the menu to enable **Edit Mode**.
4. Visit the landing page (`/`). With Sanity configured and content present, text from the landing document (title, subtitle, description, perks, button labels) will be editable via the overlay links.

### 4. Vercel preview deployments

- Deploy a branch or PR to Vercel. The toolbar is automatically available on preview URLs.
- Open the preview URL, enable **Edit Mode** in the toolbar, and use the Content Links to edit in Sanity Studio.
- Stega is enabled only when `VERCEL_ENV === "preview"`, so production builds do not include the encoded metadata.

## Exiting preview mode

When draft mode is enabled outside of Sanity Presentation tool (e.g. navigating directly to a preview URL), a floating **"Exit preview mode"** button appears in the bottom-right corner. Clicking it disables draft mode and refreshes the page to show published content. Inside Presentation tool, the button is hidden because the tool manages draft mode itself.

## Where editing is enabled

- **Landing page (`/`)** – Hero and value block content comes from the Sanity `landing` document (`hero` object). All displayed text from that document (title, subtitle, description, perk_1–3, button and status copy) is linked for Visual Editing when stega is enabled.
- Other routes that fetch content via the same Sanity client (with stega on) will also expose editable elements when Edit Mode is active.

## References

- [Sanity: Vercel Visual Editing](https://www.sanity.io/docs/visual-editing/vercel-visual-editing)
- [Vercel: Edit Mode](https://vercel.com/docs/workflow-collaboration/visual-editing)
- [Vercel: Sanity integration](https://vercel.com/docs/integrations/cms/sanity)
- [Vercel Toolbar (add to localhost)](https://vercel.com/docs/vercel-toolbar/in-production-and-localhost/add-to-localhost)
