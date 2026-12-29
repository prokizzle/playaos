## 2026-11-15 — Repository moved from the previous organization account to prokizzle

- `playa-os`, `waffles-admin`, `brcpickleballclub-com` and `wafflecamp-mobile` now live under the `prokizzle` GitHub account. GitHub redirects the old organization URLs, but every in-repo GitHub link, the `linear-release.yml` repository guard and the `gh api` command in `CLAUDE.md` now name `prokizzle/*` directly.
- The MCP registry name is `io.github.prokizzle/playaos-mcp` (`packages/mcp/server.json` and `mcpName`). It was never submitted under the old name, and `mcp-publisher login github` can only claim the namespace of the account that owns the repo. `@playaos/mcp` goes to 0.3.1 so the renamed `mcpName` ships in an npm tarball; the registry verifies ownership against npm, and 0.3.0 still carries the old name.
- CI runs on repo-scoped ARC scale sets on the self-hosted runner host (namespace `arc-runners`, scale sets `self-hosted` and `dependabot`). The org scale sets in `arc-runners` stay for the remaining org repos. `runs-on:` values are unchanged.
- Not changed: Vercel team slug (`vercel.com/<team>/...`), local checkout paths, and other repos still under the previous organization.
