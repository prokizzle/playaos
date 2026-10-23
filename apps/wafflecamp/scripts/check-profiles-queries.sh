#!/usr/bin/env bash
# check-profiles-queries.sh — CI guard for direct from("profiles") usage.
# All profile reads should use helpers from @/lib/queries/profiles.ts.
# Direct usage is only allowed in the files below (mutations, complex queries,
# realtime hooks, etc. that can't be expressed via helpers).
set -euo pipefail

ALLOWLIST=(
  # ── Helper definitions ──────────────────────────────────────────────
  "src/lib/queries/profiles.ts"

  # ── Mutations (.update / .insert / .upsert) ─────────────────────────
  "src/app/(portal)/admin/applications/actions.ts"
  "src/app/(portal)/admin/members/actions.ts"
  "src/app/(portal)/admin/members/import-actions.ts"
  "src/app/(portal)/member/onboarding/actions.ts"
  "src/app/(portal)/member/pay-dues/actions.ts"
  "src/app/(portal)/member/profile/actions.ts"
  "src/app/(public)/apply/actions.ts"
  "src/app/api/admin/members/[id]/route.ts"
  "src/app/api/member/application/route.ts"
  "src/app/api/member/preferences/route.ts"
  "src/app/api/member/profile/route.ts"
  "src/app/api/member/profile/photo/route.ts"
  "src/lib/payments/activate-if-paid.ts"
  "src/lib/webhooks/givebutter.ts"

  # ── Complex queries (.in, .neq, count, joins, multi-eq) ─────────────
  "src/app/(portal)/admin/bookkeeping/exports/actions.ts"
  "src/app/(portal)/admin/bookkeeping/exports/sheets-unified-export.ts"
  "src/app/(portal)/admin/calendar/actions.ts"
  "src/app/(portal)/admin/contacts/actions.ts"
  "src/app/(portal)/admin/contacts-sync/actions.ts"
  "src/app/(portal)/admin/dashboard/page.tsx"
  "src/app/(portal)/admin/documents/page.tsx"
  "src/app/(portal)/admin/documents/[id]/page.tsx"
  "src/app/(portal)/admin/email/actions.ts"
  "src/app/(portal)/admin/headcounts/arrivals/page.tsx"
  "src/app/(portal)/admin/headcounts/build-week/page.tsx"
  "src/app/(portal)/admin/headcounts/dietary/page.tsx"
  "src/app/(portal)/admin/headcounts/strike/page.tsx"
  "src/app/(portal)/admin/headcounts/[date]/page.tsx"
  "src/app/(portal)/admin/logistics/page.tsx"
  "src/app/(portal)/admin/logistics/unsure-dates/actions.ts"
  "src/app/(portal)/admin/meetings/actions.ts"
  "src/app/(portal)/admin/member-tags/page.tsx"
  "src/app/(portal)/admin/members/[id]/page.tsx"
  "src/app/(portal)/admin/members/export-actions.ts"
  "src/app/(portal)/admin/members/page.tsx"
  "src/app/(portal)/admin/payments/page.tsx"
  "src/app/(portal)/admin/sap/page.tsx"
  "src/app/(portal)/admin/scholarships/page.tsx"
  "src/app/(portal)/admin/settings/contracts/page.tsx"
  "src/app/(portal)/admin/settings/cron/actions.ts"
  "src/app/(portal)/admin/settings/cron/page.tsx"
  "src/app/(portal)/admin/settings/integrations/camp-calendar-actions.ts"
  "src/app/(portal)/admin/settings/integrations/page.tsx"
  "src/app/(portal)/admin/settings/page.tsx"
  "src/app/(portal)/admin/shifts/actions.ts"
  "src/app/(portal)/admin/applications/message-actions.ts"
  "src/app/(portal)/member/directory/page.tsx"
  "src/app/(portal)/member/directory/[id]/page.tsx"
  "src/app/api/admin/applications/[id]/route.ts"
  "src/app/api/admin/contacts/route.ts"
  "src/app/api/admin/interviews/feed/all/route.ts"
  "src/app/api/admin/members/route.ts"
  "src/app/api/booking/[slug]/route.ts"
  "src/app/api/booking/[slug]/[bookingId]/cancel/route.ts"
  "src/app/api/cron/application-audit/route.ts"
  "src/app/api/member/dashboard/route.ts"
  "src/app/api/member/directory/route.ts"
  "src/app/api/member/dues/route.ts"
  "src/app/api/member/notifications/route.ts"
  "src/app/api/member/whoami/route.ts"
  "src/app/api/unsubscribe/route.ts"
  "src/app/api/webhooks/resend/route.ts"
  "src/lib/analytics/identify-from-db.ts"
  "src/lib/email/resend-contacts.ts"
  "src/lib/email/send-kitchen-briefing.ts"
  "src/lib/email/send-reminders.ts"
  "src/lib/notifications/logistics.ts"
  "src/lib/queries/admin-dashboard-feed.ts"

  # ── Layout / auth / middleware (role-based routing) ──────────────────
  "src/app/(auth)/auth/callback/route.ts"
  "src/app/(auth)/login/page.tsx"
  "src/app/(marketing)/components/marketing-site-shell.tsx"
  "src/app/(portal)/admin/layout.tsx"
  "src/app/(portal)/member/layout.tsx"
  "src/app/(public)/apply/page.tsx"
  "src/app/(public)/layout.tsx"

  "src/lib/auth/post-auth.ts"
  "src/lib/calendar/feed-auth.ts"
  "src/lib/gates/server.ts"

  # ── Client-side realtime hooks ──────────────────────────────────────
  "src/hooks/use-realtime-application-activity.ts"
  "src/hooks/use-realtime-payments.ts"
  "src/hooks/use-realtime-shifts.ts"

  # ── Admin account actions (has local verifyAdmin helper) ────────────
  "src/app/(portal)/admin/accounts/actions.ts"
  "src/app/(portal)/admin/accounts/actions.test.ts"
)

violations=()

while IFS= read -r file; do
  allowed=false
  for a in "${ALLOWLIST[@]}"; do
    if [[ "$file" == "$a" ]]; then
      allowed=true
      break
    fi
  done
  if ! $allowed; then
    violations+=("$file")
  fi
done < <(grep -rl 'from("profiles")' src/ --include="*.ts" --include="*.tsx" | sort || true)

if [[ ${#violations[@]} -gt 0 ]]; then
  echo "❌ Direct from(\"profiles\") usage found outside allowlist:"
  for v in "${violations[@]}"; do
    echo "  $v"
  done
  echo ""
  echo "Use helpers from @/lib/queries/profiles.ts instead."
  echo "If the usage is intentional, add the file to the allowlist in scripts/check-profiles-queries.sh."
  exit 1
fi

echo "✅ No unallowlisted from(\"profiles\") usage found."
