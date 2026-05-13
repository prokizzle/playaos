-- Seed marketing homepage (`/`) block content for the block-canvas pilot
-- (extends PLA-436: second global page after `pricing`).
--
-- page_id `home` matches `loadPageBlocks('home')` in apps/marketing and
-- the platform editor at `/marketing/pages/home/edit`.
--
-- Idempotent: ON CONFLICT DO NOTHING so existing edited rows are kept.

INSERT INTO page_blocks (page_id, org_id, blocks)
VALUES (
  'home',
  NULL,
  $blocks$[
    {
      "id": "home-hero-1",
      "kind": "hero",
      "props": {
        "eyebrow": "Built for camp organizers",
        "title": "Camp Management, Simplified",
        "subtitle": "PlayaOS is the all-in-one platform for running your camp. Manage members, applications, shelters, shifts, payments, and kitchen operations from a single dashboard.",
        "primaryCta": { "label": "Start Free", "href": "{APP_URL}/login" },
        "secondaryCta": { "label": "See Pricing", "href": "/pricing" }
      }
    },
    {
      "id": "home-feat-1",
      "kind": "featureGrid",
      "props": {
        "heading": "Everything your camp needs",
        "features": [
          {
            "id": "home-f-1",
            "title": "Member Management",
            "body": "Track every member across seasons. Profiles, roles, contact info, and history all in one place."
          },
          {
            "id": "home-f-2",
            "title": "Applications & Onboarding",
            "body": "Customizable application forms, review workflows, and automated onboarding sequences for new members."
          },
          {
            "id": "home-f-3",
            "title": "Shelter Assignments",
            "body": "Map your camp layout, assign shelters to members, and manage capacity with visual tools."
          },
          {
            "id": "home-f-4",
            "title": "Shift Scheduling",
            "body": "Create shift templates, let members sign up, and track who showed up. Fair distribution built in."
          },
          {
            "id": "home-f-5",
            "title": "Payments & Dues",
            "body": "Collect camp dues online, track payment status, send reminders, and generate financial reports."
          },
          {
            "id": "home-f-6",
            "title": "Kitchen Operations",
            "body": "Plan meals, generate shopping lists, manage dietary needs, and coordinate kitchen shifts with AI assistance."
          }
        ]
      }
    },
    {
      "id": "home-cta-1",
      "kind": "cta",
      "props": {
        "headline": "Ready to simplify your camp?",
        "body": "Join camps already using PlayaOS to manage their operations. Get started in minutes, not days.",
        "cta": { "label": "Start Free", "href": "{APP_URL}/login" }
      }
    }
  ]$blocks$::jsonb
)
ON CONFLICT (page_id) DO NOTHING;
