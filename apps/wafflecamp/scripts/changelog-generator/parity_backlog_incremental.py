#!/usr/bin/env python3
"""
Run parity-backlog process incrementally: changelog from last-run ref to HEAD,
append to docs/plans/parity-backlog-incremental.md with suggested PLA (PlayaOS parity)
Linear issues — not WAFW. New portal work is tracked in WAFW; this output is for PLA only.
Then update the stored ref so the next run only includes new commits.

Both the state file and the markdown output are TRACKED in git. Commit them together
with the PLA Linear issues you create from the generated table: the ref file is a
watermark, so committing a run without filing its issues silently drops that range.

Usage (from repo root):
  python3 scripts/changelog-generator/parity_backlog_incremental.py

State: docs/plans/.parity-last-ref (one line: commit hash).
Output: docs/plans/parity-backlog-incremental.md (appended each run).
"""

import os
import re
import subprocess
import sys
from datetime import datetime
from pathlib import Path

# Default fork ref if .parity-last-ref is missing (e.g. first run on a new clone).
DEFAULT_FORK_REF = "05aa30b8"
STATE_FILE = "docs/plans/.parity-last-ref"
INCREMENTAL_FILE = "docs/plans/parity-backlog-incremental.md"
SCRIPT_DIR = Path(__file__).resolve().parent
GENERATOR_SCRIPT = SCRIPT_DIR / "generate_changelog.py"


def repo_root() -> Path:
    """Repo root (where .git lives)."""
    out = subprocess.run(
        ["git", "rev-parse", "--show-toplevel"],
        capture_output=True,
        text=True,
        cwd=Path.cwd(),
        check=False,
    )
    if out.returncode != 0:
        sys.exit(1)
    return Path(out.stdout.strip())


def read_last_ref(root: Path) -> str:
    state_path = root / STATE_FILE
    if not state_path.exists():
        return DEFAULT_FORK_REF
    raw = state_path.read_text().strip()
    return raw or DEFAULT_FORK_REF


def write_last_ref(root: Path, ref: str) -> None:
    state_path = root / STATE_FILE
    state_path.parent.mkdir(parents=True, exist_ok=True)
    state_path.write_text(ref.strip() + "\n")


def get_head(root: Path) -> str:
    out = subprocess.run(
        ["git", "rev-parse", "HEAD"],
        capture_output=True,
        text=True,
        cwd=root,
        check=False,
    )
    if out.returncode != 0:
        sys.exit(1)
    return out.stdout.strip()


def run_changelog_generator(root: Path, from_ref: str, to_ref: str) -> str:
    """Run generate_changelog.py from_ref..to_ref, return stdout."""
    result = subprocess.run(
        [
            sys.executable,
            str(GENERATOR_SCRIPT),
            "--from", from_ref,
            "--to", to_ref,
            "--format", "keepachangelog",
        ],
        capture_output=True,
        text=True,
        cwd=root,
        check=False,
    )
    if result.returncode != 0:
        print(result.stderr or "Changelog generator failed.", file=sys.stderr)
        sys.exit(1)
    return result.stdout


def parse_bullets(changelog_md: str) -> list[tuple[str, str]]:
    """
    Parse keepachangelog markdown into (category, bullet_text).
    Bullet text may end with (hash). We keep that in the text.
    """
    entries: list[tuple[str, str]] = []
    current_cat = ""
    for line in changelog_md.splitlines():
        if line.startswith("### "):
            current_cat = line[4:].strip()
        elif line.strip().startswith("- "):
            bullet = line.strip()[2:].strip()
            if bullet:
                entries.append((current_cat, bullet))
    return entries


def bullet_to_title(bullet: str, max_len: int = 80) -> str:
    """One-line title for Linear: strip markdown and (hash), truncate."""
    # Remove (abc1234) or (#123) at end
    text = re.sub(r"\s*\([a-f0-9]+\)\s*$", "", bullet)
    text = re.sub(r"\s*\(#\d+\)\s*$", "", text)
    # Drop **scope**: prefix for title
    text = re.sub(r"^\*\*[^*]+\*\*:\s*", "", text)
    if len(text) > max_len:
        text = text[: max_len - 3] + "..."
    return text or bullet[:max_len]


def build_suggested_issues_table(entries: list[tuple[str, str]]) -> str:
    """Markdown table: Title | Description | Ref."""
    lines = [
        "| Title | Description | Ref |",
        "|-------|-------------|-----|",
    ]
    for _cat, bullet in entries:
        title = bullet_to_title(bullet)
        # Description: full bullet; escape pipe for markdown
        desc = bullet.replace("|", "\\|")
        # Ref: extract (hash) or (#num) from bullet
        ref_match = re.search(r"\((?:#?\d+|[a-f0-9]+)\)\s*$", bullet)
        ref = ref_match.group(0).strip("()") if ref_match else ""
        lines.append(f"| {title} | {desc} | {ref} |")
    return "\n".join(lines)


def append_incremental_section(
    root: Path,
    from_ref_short: str,
    to_ref_short: str,
    changelog_md: str,
    suggested_md: str,
    run_date: str,
) -> None:
    path = root / INCREMENTAL_FILE
    path.parent.mkdir(parents=True, exist_ok=True)
    section = f"""## Incremental run: {run_date} ({from_ref_short}..{to_ref_short})

**Range:** `{from_ref_short}` → `{to_ref_short}` (new commits since last run).

### Changelog

```changelog
{changelog_md.strip()}
```

### Suggested Linear issues (PLA team)

Create these in the **PLA** team backlog for PlayaOS parity. Do not file these under **WAFW** — WAFW is for new work on this repo; PLA tracks multitenant parity.

{suggested_md}

---
"""
    if path.exists():
        content = path.read_text()
        # Insert new section after any frontmatter / title, before old sections
        if content.strip().startswith("#"):
            first_line = content.split("\n")[0]
            rest = content[len(first_line) :].lstrip("\n")
            new_content = first_line + "\n\n" + section + "\n" + rest
        else:
            new_content = section + "\n" + content
        path.write_text(new_content)
    else:
        path.write_text("# Parity backlog — incremental runs\n\n" + section)


def main() -> None:
    root = repo_root()
    os.chdir(root)

    last_ref = read_last_ref(root)
    head = get_head(root)

    if last_ref == head:
        print("No new commits since last parity run. Ref:", head[:8])
        return

    # Resolve short refs for display
    from_short = last_ref[:8] if len(last_ref) >= 8 else last_ref
    to_short = head[:8] if len(head) >= 8 else head

    changelog_md = run_changelog_generator(root, last_ref, head)
    entries = parse_bullets(changelog_md)
    suggested_md = build_suggested_issues_table(entries)
    run_date = datetime.now().strftime("%Y-%m-%d")

    append_incremental_section(
        root, from_short, to_short, changelog_md, suggested_md, run_date
    )
    write_last_ref(root, head)

    print(f"Appended incremental section to {INCREMENTAL_FILE}")
    print(f"  Range: {from_short}..{to_short} ({len(entries)} changelog entries)")
    print(f"  Next run will use ref: {to_short}")


if __name__ == "__main__":
    main()
