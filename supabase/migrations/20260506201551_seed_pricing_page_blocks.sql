-- PLA-441: seed the marketing /pricing page's block content.
--
-- This is the first concrete consumer of the block-canvas runtime
-- (PLA-436 phase 2 pilot). The marketing app fetches this row at
-- build time via the Supabase REST API + anon key (the
-- `page_blocks_read_global` RLS policy from PLA-438 allows public
-- reads on rows where `org_id IS NULL`).
--
-- page_id `'pricing'` is a global slug — no `/`, per the
-- `page_blocks_global_or_scoped` check constraint. The
-- `marketing/pricing` form mentioned in PLA-441's body predates ADR-009;
-- using the single-segment slug satisfies the constraint without
-- meaningful loss.
--
-- Idempotent insert: ON CONFLICT DO NOTHING so re-applying the
-- migration in environments that already have an edited row
-- doesn't clobber admin changes.

INSERT INTO page_blocks (page_id, org_id, blocks)
VALUES (
  'pricing',
  NULL,
  '[
    {
      "id": "hero-1",
      "kind": "hero",
      "props": {
        "title": "Pricing that grows with your camp",
        "subtitle": "Start free, upgrade when you need more. No surprises, no per-seat tax.",
        "primaryCta": { "label": "Get started free", "href": "https://app.playaos.app/sign-up" },
        "secondaryCta": { "label": "Talk to us", "href": "mailto:hello@playaos.app" }
      }
    },
    {
      "id": "feat-1",
      "kind": "featureGrid",
      "props": {
        "heading": "Everything you need to run a camp",
        "features": [
          {
            "id": "f-members",
            "title": "Member management",
            "body": "Invite, approve, and manage member rosters per camp."
          },
          {
            "id": "f-shifts",
            "title": "Shift scheduling",
            "body": "Build, publish, and track shift coverage with realtime updates."
          },
          {
            "id": "f-payments",
            "title": "Payments + dues",
            "body": "Collect dues, track balances, and reconcile per-member contributions."
          }
        ]
      }
    },
    {
      "id": "cta-1",
      "kind": "cta",
      "props": {
        "headline": "Ready to run your camp the easy way?",
        "body": "Free for up to 25 members. Upgrade any time.",
        "cta": { "label": "Start free", "href": "https://app.playaos.app/sign-up" }
      }
    }
  ]'::jsonb
)
ON CONFLICT (page_id) DO NOTHING;
