# Supabase Preview Branches

**Note:** There is no Supabase MCP in this environment. Use the [Supabase Dashboard](https://supabase.com/dashboard) and the Supabase CLI to manage branching.

## Current status (from CLI)

- **Linked project:** This repo is linked to the Supabase project **example-project** (reference `exampleprojectrefddd`). Confirm with:
  ```bash
  supabase projects list
  # The row with ● in LINKED is the current project.
  ```
- **Branches:** As of the last check, `supabase --experimental branches list` returned no rows. That usually means either:
  - The [GitHub integration](#1-enable-the-github-integration) is not enabled for this project, or
  - No branches have been created yet (e.g. no PRs with automatic branching).
- **Config:** `supabase/config.toml` has no `[remotes]` block. The default config (migrations, seed at `./seed.sql`) applies to all branches once branching is enabled.

## How to get preview branches set up

### 1. Enable the GitHub integration

1. Open [Supabase Dashboard](https://supabase.com/dashboard) and select the project you use for this app (e.g. **example-project** or your production project).
2. Go to **Project Settings** → [**Integrations**](https://supabase.com/dashboard/project/_/settings/integrations).
3. Under **GitHub Integration**, click **Authorize GitHub** and authorize Supabase.
4. Choose the GitHub repository for this app.
5. Set the **Supabase directory path** (e.g. `supabase` if the `supabase` folder is at the repo root).
6. Enable **Automatic branching** so that when a new branch/PR is created in GitHub, Supabase creates a matching preview branch.
7. Optionally enable **Supabase changes only** so Supabase branches are only created when files under the Supabase directory change.
8. Enable **Deploy to production** if you want merges to your main branch to run migrations and deploy to the linked production project.
9. Click **Enable integration**.

After this, opening a PR (or pushing a new branch, depending on options) will create a Supabase preview branch. The PR will get a comment with the branch status and a link to the branch’s API URL and keys.

### 2. Use branch URLs in Vercel previews

Each Supabase branch has its own URL and anon key. To have Vercel preview deployments use the correct branch:

- **Option A (recommended):** Use the [Vercel + Supabase integration](https://vercel.com/docs/integrations/cms/supabase) so preview deployments automatically get the Supabase branch that matches the Git branch. Configure the integration in the Vercel project and point it at your Supabase project.
- **Option B:** In Vercel, set **Preview** environment variables (or branch-specific env) so that:
  - `NEXT_PUBLIC_SUPABASE_URL` = the branch’s API URL (from the Supabase PR comment or Dashboard → Branching → select branch → URL).
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = the branch’s anon key.

Preview branches are ephemeral: they can be paused when inactive and are removed when the PR is merged or closed.

### 3. Optional: persistent branches and `config.toml`

For long-lived environments (e.g. staging), use **persistent** branches and optional `[remotes]` in `config.toml`:

1. Create a persistent branch (e.g. for `develop`):
   ```bash
   supabase --experimental branches create --persistent
   # Name it e.g. develop when prompted.
   ```
2. List branches to get the branch project ID:
   ```bash
   supabase --experimental branches list
   ```
3. In `supabase/config.toml`, add a remote (replace with your branch project ID):
   ```toml
   [remotes.staging]
   project_id = "your-branch-project-ref"

   [remotes.staging.db.seed]
   enabled = true
   sql_paths = ["./seed.sql"]
   ```

Seeding for preview branches (ephemeral) is controlled by the main `[db.seed]` in `config.toml`; your repo already has `sql_paths = ["./seed.sql"]`, so seed runs on branch deploy unless overridden per remote.

### 4. Verify from the CLI

- List branches (after at least one branch exists):
  ```bash
  supabase --experimental branches list
  ```
- Ensure local migrations are in sync with production before relying on branch migrations:
  ```bash
  supabase db push --local   # only ever push to local
  ```

## References

- [Supabase Branching](https://supabase.com/docs/guides/deployment/branching)
- [GitHub integration](https://supabase.com/docs/guides/deployment/branching/github-integration)
- [Branch configuration (config.toml)](https://supabase.com/docs/guides/deployment/branching/configuration)
- [Vercel Supabase integration](https://vercel.com/docs/integrations/cms/supabase) (for wiring preview deployments to Supabase branches)
