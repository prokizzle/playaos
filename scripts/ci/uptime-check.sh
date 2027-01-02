#!/usr/bin/env bash
# Checks each site and keeps one GitHub issue open while any of them is down, so an outage
# sends one email when it starts and one when it ends instead of one per run.
#
# UPTIME_EXTRA_URLS (secret, space-separated) holds sites this public repo should not name.
# They are reported by position only.
set -uo pipefail

TITLE="Uptime: a site is down"
ATTEMPTS="${UPTIME_ATTEMPTS:-3}"
RETRY_DELAY="${UPTIME_RETRY_DELAY:-20}"

SITES=(
  "Website|https://playaos.app/"
  "Admin console|https://app.playaos.app/api/health"
  "Sign-in|https://auth.playaos.app/api/health"
  "Camp portal|https://demo-camp.playaos.app/api/health"
  "API and database|https://api.playaos.app/health?db=true"
)
position=0
for url in ${UPTIME_EXTRA_URLS:-}; do
  position=$((position + 1))
  SITES+=("Extra site ${position}|${url}")
done

down=()
for site in "${SITES[@]}"; do
  name="${site%%|*}"
  url="${site#*|}"
  for ((attempt = 1; attempt <= ATTEMPTS; attempt++)); do
    # Prints 000 when there is no response. A redirect is not followed and counts as down.
    code=$(curl --silent --output /dev/null --max-time 20 --write-out '%{http_code}' "$url" 2>/dev/null)
    [[ "$code" == 2?? ]] && break
    ((attempt < ATTEMPTS)) && sleep "$RETRY_DELAY"
  done
  echo "${name}: ${code}"
  [[ "$code" == 2?? ]] || down+=("- ${name}: $([[ "$code" == 000 ]] && echo "no response" || echo "HTTP ${code}")")
done

open_issue=$(gh issue list --state open --author "app/github-actions" --limit 100 --json number,title \
  --jq "map(select(.title == \"${TITLE}\"))[0].number // empty") || exit 1

if ((${#down[@]} > 0)); then
  if [[ -z "$open_issue" ]]; then
    gh issue create --title "$TITLE" --assignee "$GITHUB_REPOSITORY_OWNER" \
      --body "$(printf '%s\n' "These did not respond correctly after ${ATTEMPTS} tries:" "" "${down[@]}" "" "This issue closes itself when every site responds again.")" || exit 1
  fi
  exit 0
fi

if [[ -n "$open_issue" ]]; then
  gh issue close "$open_issue" --comment "Every site responds again." || exit 1
fi
