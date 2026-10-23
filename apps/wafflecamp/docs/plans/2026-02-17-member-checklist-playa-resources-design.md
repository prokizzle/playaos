# Member Checklist & Playa Resources

## Problem

The community packing list CSV contains ~56 items across 5 categories that don't fit the packing list model: Pre Departure Tasks, Post Playa, Best Practices, Resources, and Newbie Resources. These are actionable to-dos and reference material, not physical gear. Members need a way to track personal preparation tasks and access curated playa resources.

## Design Decisions

- **Separate feature from packing list.** Packing items have 5 statuses (review/have/need/packed) suited to gear. Checklists use binary done/not-done.
- **Separate from the operational task system.** The existing `tasks` table handles camp build/operations with phases, teams, safety flags, and dependencies. Personal prep checklists are simpler.
- **Templated + custom items.** Mirrors the packing list pattern: admin-seeded templates visible to all members, plus custom items members add themselves.
- **First-timer targeting.** Items flagged `first_timer_only` only appear for members where `profiles.profiles.burning_man_before = false`.
- **DB-backed playa resources.** Replace the dead CMS stub (`getPlayaResources` returns `[]`) with a `playa_resources` table seeded from the CSV.

## Data Model

### Checklist (4 tables)

```sql
-- Template categories
checklist_categories (
  id UUID PK,
  name TEXT NOT NULL,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
)

-- Template items (admin-managed)
checklist_items (
  id UUID PK,
  category_id UUID FK -> checklist_categories,
  name TEXT NOT NULL,
  notes TEXT,
  priority TEXT CHECK (must/nice/optional/na) DEFAULT 'nice',
  first_timer_only BOOLEAN DEFAULT false,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
)

-- Per-member completion tracking
member_checklist_progress (
  id UUID PK,
  user_id UUID FK -> profiles,
  item_id UUID FK -> checklist_items,
  completed BOOLEAN DEFAULT false,
  year INT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, item_id, year)
)

-- Custom items added by members
member_custom_checklist_items (
  id UUID PK,
  user_id UUID FK -> profiles,
  category_id UUID FK -> checklist_categories,
  name TEXT NOT NULL,
  completed BOOLEAN DEFAULT false,
  year INT NOT NULL,
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  created_at TIMESTAMPTZ DEFAULT NOW()
)
```

### Playa Resources (1 table)

```sql
playa_resources (
  id UUID PK,
  title TEXT NOT NULL,
  summary TEXT,
  external_url TEXT,
  icon TEXT,              -- emoji
  category TEXT NOT NULL, -- 'principles', 'guides', 'tips', 'newbie'
  first_timer_only BOOLEAN DEFAULT false,
  sort_order INT DEFAULT 0,
  created_at TIMESTAMPTZ DEFAULT NOW()
)
```

### RLS Policies

All tables follow the packing list pattern:
- Categories, items, and resources: readable by authenticated users
- Progress and custom items: members manage their own (WHERE user_id = auth.uid())
- Admins can manage all template data

## Seed Data

### Checklist Categories

1. **Pre Departure** (sort_order: 1)
2. **Post Event** (sort_order: 2)

### Checklist Items — Pre Departure (12 items)

| # | Name | Priority | First Timer Only |
|---|------|----------|-----------------|
| 1 | Review Playa Resources page | must | no |
| 2 | Get rest before the long drive | must | no |
| 3 | Notify someone of your plans | must | no |
| 4 | Make arrangements for pets and plants | must | no |
| 5 | Save energy — turn off AC, electronics, appliances | must | no |
| 6 | Set up email auto response | must | no |
| 7 | Clean out perishables from fridge | nice | no |
| 8 | Get cash from ATM | nice | no |
| 9 | Pay bills | nice | no |
| 10 | Print out or download maps, guides, etc. | nice | no |
| 11 | Charge all batteries | optional | no |
| 12 | Put mail on hold | optional | no |
| 13 | Read the First Timers Guide to Burning Man | must | yes |
| 14 | Read the Emotional Survival Guide | must | yes |
| 15 | Watch the Newbie Orientation video | must | yes |

### Checklist Items — Post Event (9 items)

| # | Name | Priority | First Timer Only |
|---|------|----------|-----------------|
| 1 | Dispose of trash properly | must | no |
| 2 | Allow 2 days before taking on responsibilities | must | no |
| 3 | Read the Post-Playa Decompression Guide | must | no |
| 4 | Spray club soda to remove alkaline dust from car | must | no |
| 5 | Clean clothing and shoes ASAP (add white vinegar to laundry) | must | no |
| 6 | Clean your bike thoroughly | must | no |
| 7 | Reflect on life lessons from the burn | nice | no |
| 8 | Cope with post-Burning Man blues (it's normal) | nice | no |
| 9 | Take care of playa re-entry | nice | no |

### Playa Resources (~36 items)

Seeded from CSV categories: Resources, Best Practices & Lessons Learned, Resources - Newbie's.

Organized by `category` field:
- **principles**: Ten Principles of Burning Man
- **guides**: First Timers Guide, Emotional Survival Guide, How to deal with cops, 10 Tips for Staying Healthy, Rebar 101, Newbie Orientation
- **tips**: Best Practices items (open mind, MOOP, lock your car, etc.)
- **newbie**: Items flagged `first_timer_only = true` (First Timers Guide, Emotional Survival Guide, Rebar 101, Newbie Orientation)

Note: Some items appear in both guides and newbie categories via the `first_timer_only` flag — they show for everyone but are highlighted for first-timers.

## Member UX

### Checklist Page (`/member/checklist`)

- Two collapsible sections: "Pre Departure" and "Post Event"
- Each item: checkbox + label, expandable notes
- First-timer items appear inline with a small "First Timer" badge
- Progress bar per category ("8/14 complete")
- Items sorted by priority (must → nice → optional)
- "Add item" button per category for custom items
- Custom items show below template items with a delete option

### Playa Resources Page (`/member/playa`)

- Replace CMS stub with DB query to `playa_resources`
- Group resources by category with section headers
- Each resource: card with icon, title, summary, external link
- First-timer resources highlighted with badge for `profiles.burning_man_before = false` members
- Existing Events and Art tabs remain unchanged

## Files

### New Files

- `src/app/(portal)/member/checklist/page.tsx` — server component
- `src/app/(portal)/member/checklist/actions.ts` — toggleItem, addCustomItem, deleteCustomItem
- `src/app/(portal)/member/checklist/checklist.tsx` — client component

### Modified Files

- `src/app/(portal)/member/playa/page.tsx` — replace CMS call with Supabase query
- `src/app/(portal)/member/playa/actions.ts` — add getResources()

### Migrations

- `00162_create_member_checklist.sql` — 4 tables + RLS + seed data
- `00163_create_playa_resources.sql` — 1 table + RLS + seed data

### Cleanup

- `src/lib/cms/index.ts` — remove `getPlayaResources` stub

## Not In Scope (v1)

- Admin CRUD pages for checklist templates or playa resources
- Mobile app checklist
- Notifications or reminders for incomplete items
