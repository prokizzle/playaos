## 2026-12-31 — One npm publish workflow with `next` prereleases (ADR-141)

- `publish-packages.yml` replaces six per-package workflows. It publishes new stable versions to `latest`, and a prerelease of all six packages to `next` on every core merge that changes one of them. The prereleases are pinned to each other, so install them as a set.
- Public packages declare `repository`, which npm trusted publishing checks.
- `@playaos/embed-sdk` ships the MIT license its `package.json` declares. Its tarball was picking up the root AGPL file.
