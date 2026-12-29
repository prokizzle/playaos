### Claude Code hooks read the edited path from stdin (playa-6oj8u)

Both hooks in `.claude/settings.json` read `$FILE_PATH`, which Claude Code never sets (it sends the tool input as JSON on stdin), so the Biome format hook never formatted and the `.env*` / `pnpm-lock.yaml` guard never blocked. They now read `.tool_input.file_path` with `jq`. The guard exits 2 (Claude Code's blocking code; 1 is a non-blocking error), and the formatter calls the repo's `node_modules/.bin/biome` instead of `npx`.
