# CASL Authorization: Replace super_admin Role with Admin Permission

**Date:** 2026-03-06
**Status:** Approved

## Problem

`super_admin` exists as a top-level role alongside `applicant`, `member`, and `admin`. This creates a 4-tier hierarchy where `super_admin` is really just an admin with elevated permissions. The codebase has 270 occurrences of `super_admin` across 69 files, mixing role checks with capability checks.

Meanwhile, `admin_roles` (finance, operations, membership, scholarship) already provide capability-based access control for admins. `super_admin` should be a capability, not a separate role.

## Solution

1. Collapse the role enum to `applicant | member | admin`
2. Add `super_admin` to the `admin_roles` array
3. Introduce CASL (`@casl/ability`) for server-side authorization
4. Keep middleware lightweight (JWT role only) and RLS in Postgres

## Role Model

### Before

```
profiles.role: applicant | member | admin | super_admin
profiles.admin_roles: finance | operations | membership | scholarship
```

### After

```
profiles.role: applicant | member | admin
profiles.admin_roles: super_admin | finance | operations | membership | scholarship
```

Users with `super_admin` in `admin_roles` get `can('manage', 'all')` — equivalent to having every other admin_role plus access to settings, role assignment, and other elevated actions.

## CASL Ability Definitions

New file: `src/lib/auth/abilities.ts`

### Subjects

| Subject | What it gates |
|---|---|
| `Payment` | Payments, dues, refunds, discounts, budget |
| `Shift` | Shifts, headcounts |
| `Inventory` | Inventory, packing list, bikes |
| `Shelter` | Shelters |
| `Member` | Member profiles, directory, import/export, invites |
| `Application` | Applications, interviews |
| `Document` | Documents, waivers, signing |
| `Email` | Broadcasts, bulk emails, email templates |
| `Scholarship` | Scholarship applications and awards |
| `Budget` | Budget, vendors |
| `Settings` | App settings, pricing, cron, integrations, teams, years, CMS accounts |

### Admin Role to Subject Mapping

| admin_role | Subjects (manage) |
|---|---|
| `super_admin` | `all` |
| `finance` | Payment, Budget, Scholarship |
| `operations` | Shift, Inventory, Shelter |
| `membership` | Member, Application, Document, Email |
| `scholarship` | Scholarship |

### API

```typescript
import { createMongoAbility, AbilityBuilder, ForbiddenError } from '@casl/ability';

type AdminRole = 'super_admin' | 'finance' | 'operations' | 'membership' | 'scholarship';
type Action = 'manage' | 'create' | 'read' | 'update' | 'delete';
type Subject = 'all' | 'Payment' | 'Shift' | 'Member' | 'Settings' | 'Email' |
               'Inventory' | 'Shelter' | 'Application' | 'Document' |
               'Scholarship' | 'Budget';

function defineAbilitiesFor(role: string, adminRoles: AdminRole[]) {
  const { can, build } = new AbilityBuilder(createMongoAbility);

  if (role === 'member' || role === 'admin') {
    can('read', 'Member'); // own profile
  }

  if (role === 'admin') {
    // All admins can read the admin panel
    can('read', 'all');

    if (adminRoles.includes('super_admin')) {
      can('manage', 'all');
    } else {
      if (adminRoles.includes('finance')) {
        can('manage', ['Payment', 'Budget', 'Scholarship']);
      }
      if (adminRoles.includes('operations')) {
        can('manage', ['Shift', 'Inventory', 'Shelter']);
      }
      if (adminRoles.includes('membership')) {
        can('manage', ['Member', 'Application', 'Document', 'Email']);
      }
      if (adminRoles.includes('scholarship')) {
        can('manage', 'Scholarship');
      }
    }
  }

  return build();
}
```

### Server-Side Helper

```typescript
// src/lib/auth/abilities.ts
export async function getAbility() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) throw new AuthError();

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, admin_roles')
    .eq('id', user.id)
    .single();

  return defineAbilitiesFor(
    profile?.role ?? 'applicant',
    (profile?.admin_roles as AdminRole[]) ?? []
  );
}

// Usage in server actions:
const ability = await getAbility();
ForbiddenError.from(ability).throwUnlessCan('manage', 'Settings');
```

## Layer Responsibilities

### Middleware (no change to approach)

Stays lightweight. Only checks JWT `role` for route-level gating:
- `/admin/*` requires `role = 'admin'`
- `/member/*` requires `role = 'member'` or higher

Remove `super_admin` from `ROLE_LEVELS` — `admin` becomes the highest level (3).

### Server Actions / API Routes

Replace all `role === 'super_admin'` checks with CASL ability checks. The `ForbiddenError` from CASL integrates with `withErrorHandling()` — catch it and return 403.

### RLS Policies (Postgres)

Update the `current_user_has_role()` function to check if `'super_admin'` is in `admin_roles` and treat it as "has all roles":

```sql
CREATE OR REPLACE FUNCTION current_user_has_role(role_name TEXT)
RETURNS BOOLEAN AS $$
BEGIN
  RETURN EXISTS (
    SELECT 1 FROM profiles
    WHERE id = auth.uid()
    AND (
      role_name = ANY(admin_roles)
      OR 'super_admin' = ANY(admin_roles)
    )
  );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;
```

Remove all `role = 'super_admin'` checks from RLS policies — replace with `current_user_has_role('super_admin')` or the appropriate capability role.

### UI

- Admin profile editor: role dropdown shows `applicant | member | admin` only
- Admin roles checkboxes include `super_admin` option
- Only users with `super_admin` permission can assign `super_admin` to others
- Only users with `super_admin` permission can change other users' roles

## Database Migration

```sql
-- 1. Add super_admin to admin_roles for existing super_admin users
UPDATE profiles
SET admin_roles = array_append(
  COALESCE(admin_roles, '{}'),
  'super_admin'
)
WHERE role = 'super_admin'
AND NOT ('super_admin' = ANY(COALESCE(admin_roles, '{}')));

-- 2. Change role from super_admin to admin
UPDATE profiles
SET role = 'admin'
WHERE role = 'super_admin';

-- 3. Update CHECK constraint
ALTER TABLE profiles
DROP CONSTRAINT IF EXISTS profiles_role_check;

ALTER TABLE profiles
ADD CONSTRAINT profiles_role_check
CHECK (role IN ('applicant', 'member', 'admin'));

-- 4. Update app_role enum (drop and recreate)
-- Note: requires dropping/recreating dependent objects

-- 5. Update RLS functions
-- (current_user_has_role, has_admin_role as shown above)

-- 6. Update all RLS policies that check role = 'super_admin'
```

## Migration Strategy (Code)

1. DB migration: update constraint, migrate users, update RLS functions and policies
2. Install `@casl/ability`, create `src/lib/auth/abilities.ts`
3. Update `src/lib/auth/roles.ts` to use CASL internally (backward-compatible)
4. Sweep files replacing `role === 'super_admin'` with ability checks
5. Update admin profile editor UI (role dropdown, admin_roles checkboxes)
6. Update middleware `ROLE_LEVELS` (remove `super_admin`)
7. Regenerate DB types (`pnpm db:types && pnpm db:pull`)

## Files Affected

~69 files with `super_admin` references. Key files:

- `src/lib/auth/roles.ts` — rewrite to use CASL
- `src/lib/auth/abilities.ts` — new file
- `src/lib/supabase/middleware.ts` — remove super_admin from ROLE_LEVELS
- `src/lib/gates/server.ts` — use abilities instead of role check
- `src/lib/contracts/login-redirect.ts` — update role checks
- `src/app/(portal)/admin/layout.tsx` — use abilities for isSuperAdmin
- `src/app/(portal)/admin/settings/page.tsx` — use abilities
- `src/app/(portal)/admin/members/[id]/admin-profile-editor.tsx` — update UI
- `supabase/migrations/` — new migration for role constraint + RLS updates
