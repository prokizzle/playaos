# Changelog fragments

New changelog entries go here, **one file per change**. Do not edit `../changelog.md`: it is the frozen archive of entries written before 2026-11-05.

## Why

Every PR used to prepend to the single `changelog.md`. Each merge then left all other open PRs conflicting on that file, and each needed another rebase and a full CI run. Separate files never conflict.

## How

- File name: `YYYY-MM-DD-<bead-id-or-slug>.md`. Use the date the PR opens. Add a short suffix if one bead ships more than one PR, for example `2026-11-05-playa-0i3qp.11.3.13-review.md`.
- Content: the same shape as an archive entry, one `##` heading followed by bullets:

  ```markdown
  ## 2026-11-05 — MCP tools take an event (playa-0i3qp.11.3.13)

  - What changed, for whom, and what did not change.
  ```

- Review follow-ups for the same PR edit that PR's fragment. Do not add a second file.

## Reading the history

Newest first: list this directory in reverse name order, then read `../changelog.md`.

```bash
ls -r context/evolution/changelog.d/*.md | grep -v README | xargs cat; cat context/evolution/changelog.md
```
