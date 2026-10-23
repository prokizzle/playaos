# Phase 5: Shifts & Documents Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement shift scheduling with sheltermate/pod coordination, document hub with signature tracking, and automated document reminders.

**Architecture:** Shift system enforces arrival/departure dates for eligibility. Documents can be required (with signature tracking) or resources (view-only). Reminders are scheduled based on document deadlines.

**Tech Stack:** Next.js 16, Supabase, Supabase Storage (for documents), shadcn/ui, date-fns

---

## Task 1: Shift Type & Slot Management

**Files:**
- Create migration: `supabase/migrations/00022_create_shift_views.sql`
- Create: `src/app/(portal)/admin/shifts/page.tsx`
- Create: `src/app/(portal)/admin/shifts/actions.ts`
- Create: `src/components/admin/shift-calendar.tsx`
- Create: `src/components/admin/create-shift-dialog.tsx`

**Step 1: Create shift helper views**

```sql
-- supabase/migrations/00022_create_shift_views.sql

-- View for shift details with signup counts
CREATE VIEW shift_details AS
SELECT
  s.id,
  s.shift_date,
  s.start_time,
  s.end_time,
  s.max_slots,
  s.notes,
  s.year,
  st.id AS shift_type_id,
  st.name AS shift_type_name,
  st.description AS shift_type_description,
  st.duration_hours,
  COUNT(ss.id) AS current_signups,
  s.max_slots - COUNT(ss.id) AS available_slots
FROM shifts s
JOIN shift_types st ON s.shift_type_id = st.id
LEFT JOIN shift_signups ss ON s.id = ss.shift_id AND ss.status != 'cancelled'
GROUP BY s.id, st.id;

-- View for member shift eligibility based on arrival/departure
CREATE VIEW member_shift_eligibility AS
SELECT
  m.id AS member_id,
  s.id AS shift_id,
  s.shift_date,
  CASE
    WHEN m.arrival_date IS NULL OR m.departure_date IS NULL THEN false
    WHEN s.shift_date >= m.arrival_date AND s.shift_date <= m.departure_date THEN true
    ELSE false
  END AS is_eligible,
  CASE
    WHEN m.is_build_week = true AND s.shift_date < '2026-08-25' THEN true -- Build week dates
    ELSE false
  END AS is_build_week_shift
FROM members m
CROSS JOIN shifts s
WHERE m.status = 'active';
```

**Step 2: Run migration**

```bash
supabase db reset
```

**Step 3: Create shift admin actions**

```typescript
// src/app/(portal)/admin/shifts/actions.ts
'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

export async function createShiftType(formData: FormData) {
  const supabase = await createClient();

  const name = formData.get('name') as string;
  const description = formData.get('description') as string;
  const durationHours = parseFloat(formData.get('duration_hours') as string);

  const { error } = await supabase
    .from('shift_types')
    .insert({ name, description, duration_hours: durationHours });

  if (error) return { error: error.message };

  revalidatePath('/admin/shifts');
  return { success: true };
}

export async function createShift(formData: FormData) {
  const supabase = await createClient();

  const shiftTypeId = formData.get('shift_type_id') as string;
  const shiftDate = formData.get('shift_date') as string;
  const startTime = formData.get('start_time') as string;
  const endTime = formData.get('end_time') as string;
  const maxSlots = parseInt(formData.get('max_slots') as string);
  const notes = formData.get('notes') as string;
  const year = new Date().getFullYear();

  const { error } = await supabase
    .from('shifts')
    .insert({
      shift_type_id: shiftTypeId,
      shift_date: shiftDate,
      start_time: startTime,
      end_time: endTime,
      max_slots: maxSlots,
      notes,
      year,
    });

  if (error) return { error: error.message };

  revalidatePath('/admin/shifts');
  return { success: true };
}

export async function bulkCreateShifts(
  shiftTypeId: string,
  dates: string[],
  startTime: string,
  endTime: string,
  maxSlots: number
) {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const shifts = dates.map(date => ({
    shift_type_id: shiftTypeId,
    shift_date: date,
    start_time: startTime,
    end_time: endTime,
    max_slots: maxSlots,
    year,
  }));

  const { error } = await supabase
    .from('shifts')
    .insert(shifts);

  if (error) return { error: error.message };

  revalidatePath('/admin/shifts');
  return { success: true };
}

export async function deleteShift(shiftId: string) {
  const supabase = await createClient();

  // First delete signups
  await supabase
    .from('shift_signups')
    .delete()
    .eq('shift_id', shiftId);

  const { error } = await supabase
    .from('shifts')
    .delete()
    .eq('id', shiftId);

  if (error) return { error: error.message };

  revalidatePath('/admin/shifts');
  return { success: true };
}

export async function assignMemberToShift(
  shiftId: string,
  memberId: string,
  adminId: string
) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('shift_signups')
    .insert({
      shift_id: shiftId,
      member_id: memberId,
      signed_up_by: adminId,
      status: 'confirmed',
    });

  if (error) return { error: error.message };

  revalidatePath('/admin/shifts');
  return { success: true };
}

export async function removeShiftSignup(signupId: string) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('shift_signups')
    .delete()
    .eq('id', signupId);

  if (error) return { error: error.message };

  revalidatePath('/admin/shifts');
  return { success: true };
}
```

**Step 4: Create shift dialog component**

```typescript
// src/components/admin/create-shift-dialog.tsx
'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { createShift } from '@/app/(portal)/admin/shifts/actions';

interface ShiftType {
  id: string;
  name: string;
  duration_hours: number;
}

interface CreateShiftDialogProps {
  shiftTypes: ShiftType[];
  defaultDate?: string;
}

export function CreateShiftDialog({ shiftTypes, defaultDate }: CreateShiftDialogProps) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    const result = await createShift(formData);
    setLoading(false);
    if (result.success) {
      setOpen(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Add Shift</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Create Shift</DialogTitle>
        </DialogHeader>
        <form action={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label>Shift Type</Label>
            <Select name="shift_type_id" required>
              <SelectTrigger>
                <SelectValue placeholder="Select type" />
              </SelectTrigger>
              <SelectContent>
                {shiftTypes.map((type) => (
                  <SelectItem key={type.id} value={type.id}>
                    {type.name} ({type.duration_hours}h)
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="shift_date">Date</Label>
            <Input
              id="shift_date"
              name="shift_date"
              type="date"
              defaultValue={defaultDate}
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label htmlFor="start_time">Start Time</Label>
              <Input
                id="start_time"
                name="start_time"
                type="time"
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="end_time">End Time</Label>
              <Input
                id="end_time"
                name="end_time"
                type="time"
                required
              />
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="max_slots">Max Signups</Label>
            <Input
              id="max_slots"
              name="max_slots"
              type="number"
              min="1"
              defaultValue="6"
              required
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="notes">Notes (optional)</Label>
            <Input id="notes" name="notes" />
          </div>

          <Button type="submit" disabled={loading} className="w-full">
            {loading ? 'Creating...' : 'Create Shift'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

**Step 5: Create shift calendar component**

```typescript
// src/components/admin/shift-calendar.tsx
'use client';

import { useState } from 'react';
import { format, startOfWeek, addDays, isSameDay } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronLeft, ChevronRight } from 'lucide-react';

interface ShiftSignup {
  id: string;
  member_name: string;
  status: string;
}

interface Shift {
  id: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  shift_type_name: string;
  signups: ShiftSignup[];
}

interface ShiftCalendarProps {
  shifts: Shift[];
  onShiftClick?: (shift: Shift) => void;
}

export function ShiftCalendar({ shifts, onShiftClick }: ShiftCalendarProps) {
  const [weekStart, setWeekStart] = useState(() =>
    startOfWeek(new Date(), { weekStartsOn: 0 })
  );

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  function getShiftsForDay(date: Date) {
    return shifts.filter(s =>
      isSameDay(new Date(s.shift_date), date)
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button
          variant="outline"
          size="icon"
          onClick={() => setWeekStart(addDays(weekStart, -7))}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <h2 className="text-lg font-semibold">
          Week of {format(weekStart, 'MMM d, yyyy')}
        </h2>
        <Button
          variant="outline"
          size="icon"
          onClick={() => setWeekStart(addDays(weekStart, 7))}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      <div className="grid grid-cols-7 gap-2">
        {days.map((day) => (
          <Card key={day.toISOString()} className="min-h-[200px]">
            <CardHeader className="p-2">
              <CardTitle className="text-sm">
                {format(day, 'EEE M/d')}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-2 space-y-2">
              {getShiftsForDay(day).map((shift) => (
                <div
                  key={shift.id}
                  className="p-2 bg-muted rounded text-xs cursor-pointer hover:bg-muted/80"
                  onClick={() => onShiftClick?.(shift)}
                >
                  <p className="font-medium">{shift.shift_type_name}</p>
                  <p className="text-muted-foreground">
                    {shift.start_time?.slice(0, 5)} - {shift.end_time?.slice(0, 5)}
                  </p>
                  <Badge
                    variant={shift.signups.length >= shift.max_slots ? 'default' : 'outline'}
                    className="mt-1"
                  >
                    {shift.signups.length}/{shift.max_slots}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
```

**Step 6: Create admin shifts page**

```typescript
// src/app/(portal)/admin/shifts/page.tsx
import { createClient } from '@/lib/supabase/server';
import { ShiftCalendar } from '@/components/admin/shift-calendar';
import { CreateShiftDialog } from '@/components/admin/create-shift-dialog';

export default async function AdminShiftsPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: shiftTypes } = await supabase
    .from('shift_types')
    .select('id, name, duration_hours')
    .order('name');

  const { data: shifts } = await supabase
    .from('shifts')
    .select(`
      id,
      shift_date,
      start_time,
      end_time,
      max_slots,
      notes,
      shift_type:shift_types(name),
      shift_signups(
        id,
        status,
        member:members(name)
      )
    `)
    .eq('year', year)
    .order('shift_date', { ascending: true });

  const transformedShifts = shifts?.map(s => ({
    id: s.id,
    shift_date: s.shift_date,
    start_time: s.start_time,
    end_time: s.end_time,
    max_slots: s.max_slots,
    shift_type_name: s.shift_type?.name || 'Unknown',
    signups: s.shift_signups.map((su: any) => ({
      id: su.id,
      member_name: su.member?.name || 'Unknown',
      status: su.status,
    })),
  })) || [];

  return (
    <div className="container py-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Shift Calendar</h1>
        <CreateShiftDialog shiftTypes={shiftTypes || []} />
      </div>

      <ShiftCalendar shifts={transformedShifts} />
    </div>
  );
}
```

**Step 7: Commit**

```bash
git add supabase/migrations/00022_create_shift_views.sql src/app/\(portal\)/admin/shifts src/components/admin/shift-calendar.tsx src/components/admin/create-shift-dialog.tsx
git commit -m "feat: add admin shift calendar with creation dialog"
```

---

## Task 2: Member Shift Signup

**Files:**
- Create: `src/app/(portal)/member/shifts/page.tsx`
- Create: `src/app/(portal)/member/shifts/actions.ts`
- Create: `src/components/shifts/available-shifts.tsx`
- Create: `src/components/shifts/my-shifts.tsx`
- Create: `src/components/shifts/sheltermate-suggestions.tsx`

**Step 1: Create member shift actions**

```typescript
// src/app/(portal)/member/shifts/actions.ts
'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

export async function signUpForShift(shiftId: string) {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated' };

  const { data: member } = await supabase
    .from('members')
    .select('id, arrival_date, departure_date, status')
    .eq('auth_user_id', user.id)
    .single();

  if (!member) return { error: 'Member not found' };
  if (member.status !== 'active') return { error: 'Only active members can sign up for shifts' };

  // Check shift exists and has capacity
  const { data: shift } = await supabase
    .from('shifts')
    .select(`
      id,
      shift_date,
      max_slots,
      shift_signups(count)
    `)
    .eq('id', shiftId)
    .single();

  if (!shift) return { error: 'Shift not found' };

  const currentSignups = shift.shift_signups?.[0]?.count || 0;
  if (currentSignups >= shift.max_slots) {
    return { error: 'Shift is full' };
  }

  // Check eligibility (within arrival/departure)
  if (member.arrival_date && member.departure_date) {
    const shiftDate = new Date(shift.shift_date);
    const arrival = new Date(member.arrival_date);
    const departure = new Date(member.departure_date);

    if (shiftDate < arrival || shiftDate > departure) {
      return { error: 'Shift is outside your attendance dates' };
    }
  }

  // Check not already signed up
  const { data: existing } = await supabase
    .from('shift_signups')
    .select('id')
    .eq('shift_id', shiftId)
    .eq('member_id', member.id)
    .single();

  if (existing) return { error: 'Already signed up for this shift' };

  const { error } = await supabase
    .from('shift_signups')
    .insert({
      shift_id: shiftId,
      member_id: member.id,
      signed_up_by: member.id,
      status: 'signed_up',
    });

  if (error) return { error: error.message };

  revalidatePath('/member/shifts');
  return { success: true };
}

export async function cancelShiftSignup(signupId: string) {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated' };

  const { data: member } = await supabase
    .from('members')
    .select('id')
    .eq('auth_user_id', user.id)
    .single();

  if (!member) return { error: 'Member not found' };

  // Verify the signup belongs to this member
  const { data: signup } = await supabase
    .from('shift_signups')
    .select('id, member_id')
    .eq('id', signupId)
    .single();

  if (!signup || signup.member_id !== member.id) {
    return { error: 'Signup not found' };
  }

  const { error } = await supabase
    .from('shift_signups')
    .delete()
    .eq('id', signupId);

  if (error) return { error: error.message };

  revalidatePath('/member/shifts');
  return { success: true };
}
```

**Step 2: Create sheltermate suggestions component**

```typescript
// src/components/shifts/sheltermate-suggestions.tsx
import { Badge } from '@/components/ui/badge';

interface SheltermateShift {
  shift_id: string;
  shift_type_name: string;
  shift_date: string;
  start_time: string;
  member_name: string;
  relationship: 'sheltermate' | 'podmate';
}

interface SheltermateSuggestionsProps {
  suggestions: SheltermateShift[];
  onSignUp: (shiftId: string) => void;
}

export function SheltermateSuggestions({ suggestions, onSignUp }: SheltermateSuggestionsProps) {
  if (suggestions.length === 0) return null;

  return (
    <div className="bg-muted/50 rounded-lg p-4">
      <h3 className="font-medium mb-3">Shift with Your Neighbors</h3>
      <p className="text-sm text-muted-foreground mb-4">
        Your sheltermates and podmates are working these shifts:
      </p>
      <div className="space-y-2">
        {suggestions.slice(0, 5).map((s) => (
          <div
            key={`${s.shift_id}-${s.member_name}`}
            className="flex items-center justify-between bg-background p-3 rounded"
          >
            <div>
              <p className="font-medium text-sm">{s.shift_type_name}</p>
              <p className="text-xs text-muted-foreground">
                {new Date(s.shift_date).toLocaleDateString()} at {s.start_time?.slice(0, 5)}
              </p>
              <p className="text-xs">
                with <span className="font-medium">{s.member_name}</span>
                <Badge variant="outline" className="ml-2 text-xs">
                  {s.relationship}
                </Badge>
              </p>
            </div>
            <button
              onClick={() => onSignUp(s.shift_id)}
              className="text-sm text-primary hover:underline"
            >
              Join
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
```

**Step 3: Create my shifts component**

```typescript
// src/components/shifts/my-shifts.tsx
'use client';

import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { cancelShiftSignup } from '@/app/(portal)/member/shifts/actions';
import { useState } from 'react';

interface MyShift {
  signup_id: string;
  shift_id: string;
  shift_type_name: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  status: string;
}

interface MyShiftsProps {
  shifts: MyShift[];
}

export function MyShifts({ shifts }: MyShiftsProps) {
  const [loading, setLoading] = useState<string | null>(null);

  async function handleCancel(signupId: string) {
    setLoading(signupId);
    await cancelShiftSignup(signupId);
    setLoading(null);
  }

  const upcomingShifts = shifts
    .filter(s => new Date(s.shift_date) >= new Date())
    .sort((a, b) => new Date(a.shift_date).getTime() - new Date(b.shift_date).getTime());

  const pastShifts = shifts
    .filter(s => new Date(s.shift_date) < new Date())
    .sort((a, b) => new Date(b.shift_date).getTime() - new Date(a.shift_date).getTime());

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Upcoming Shifts</CardTitle>
        </CardHeader>
        <CardContent>
          {upcomingShifts.length === 0 ? (
            <p className="text-muted-foreground">No upcoming shifts scheduled.</p>
          ) : (
            <div className="space-y-3">
              {upcomingShifts.map((shift) => (
                <div
                  key={shift.signup_id}
                  className="flex items-center justify-between p-3 border rounded"
                >
                  <div>
                    <p className="font-medium">{shift.shift_type_name}</p>
                    <p className="text-sm text-muted-foreground">
                      {new Date(shift.shift_date).toLocaleDateString('en-US', {
                        weekday: 'long',
                        month: 'long',
                        day: 'numeric',
                      })}
                    </p>
                    <p className="text-sm text-muted-foreground">
                      {shift.start_time?.slice(0, 5)} - {shift.end_time?.slice(0, 5)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge>{shift.status}</Badge>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleCancel(shift.signup_id)}
                      disabled={loading === shift.signup_id}
                    >
                      {loading === shift.signup_id ? 'Canceling...' : 'Cancel'}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {pastShifts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Past Shifts</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {pastShifts.slice(0, 5).map((shift) => (
                <div
                  key={shift.signup_id}
                  className="flex items-center justify-between p-3 bg-muted/50 rounded"
                >
                  <div>
                    <p className="font-medium">{shift.shift_type_name}</p>
                    <p className="text-sm text-muted-foreground">
                      {new Date(shift.shift_date).toLocaleDateString()}
                    </p>
                  </div>
                  <Badge variant={shift.status === 'completed' ? 'default' : 'secondary'}>
                    {shift.status}
                  </Badge>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
```

**Step 4: Create available shifts component**

```typescript
// src/components/shifts/available-shifts.tsx
'use client';

import { useState } from 'react';
import { format, startOfWeek, addDays } from 'date-fns';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { signUpForShift } from '@/app/(portal)/member/shifts/actions';

interface AvailableShift {
  id: string;
  shift_type_name: string;
  shift_date: string;
  start_time: string;
  end_time: string;
  max_slots: number;
  current_signups: number;
  is_eligible: boolean;
}

interface AvailableShiftsProps {
  shifts: AvailableShift[];
  arrivalDate: string | null;
  departureDate: string | null;
}

export function AvailableShifts({ shifts, arrivalDate, departureDate }: AvailableShiftsProps) {
  const [weekStart, setWeekStart] = useState(() => {
    // Start from arrival date if set, otherwise current week
    if (arrivalDate) {
      return startOfWeek(new Date(arrivalDate), { weekStartsOn: 0 });
    }
    return startOfWeek(new Date(), { weekStartsOn: 0 });
  });
  const [loading, setLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSignUp(shiftId: string) {
    setLoading(shiftId);
    setError(null);
    const result = await signUpForShift(shiftId);
    if (result.error) {
      setError(result.error);
    }
    setLoading(null);
  }

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));

  function getShiftsForDay(date: Date) {
    return shifts.filter(s =>
      format(new Date(s.shift_date), 'yyyy-MM-dd') === format(date, 'yyyy-MM-dd')
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <Button
          variant="outline"
          size="icon"
          onClick={() => setWeekStart(addDays(weekStart, -7))}
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <h2 className="text-lg font-semibold">
          Week of {format(weekStart, 'MMM d, yyyy')}
        </h2>
        <Button
          variant="outline"
          size="icon"
          onClick={() => setWeekStart(addDays(weekStart, 7))}
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>

      {error && (
        <div className="bg-destructive/10 text-destructive p-3 rounded text-sm">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-7 gap-2">
        {days.map((day) => {
          const dayShifts = getShiftsForDay(day);
          const isInRange = arrivalDate && departureDate
            ? day >= new Date(arrivalDate) && day <= new Date(departureDate)
            : true;

          return (
            <Card
              key={day.toISOString()}
              className={`min-h-[150px] ${!isInRange ? 'opacity-50' : ''}`}
            >
              <CardHeader className="p-2">
                <CardTitle className="text-sm">
                  {format(day, 'EEE M/d')}
                </CardTitle>
              </CardHeader>
              <CardContent className="p-2 space-y-2">
                {dayShifts.map((shift) => {
                  const isFull = shift.current_signups >= shift.max_slots;
                  const canSignUp = shift.is_eligible && !isFull;

                  return (
                    <div
                      key={shift.id}
                      className="p-2 bg-muted rounded text-xs"
                    >
                      <p className="font-medium">{shift.shift_type_name}</p>
                      <p className="text-muted-foreground">
                        {shift.start_time?.slice(0, 5)} - {shift.end_time?.slice(0, 5)}
                      </p>
                      <div className="flex items-center justify-between mt-1">
                        <Badge variant={isFull ? 'secondary' : 'outline'}>
                          {shift.current_signups}/{shift.max_slots}
                        </Badge>
                        {canSignUp && (
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-6 text-xs"
                            onClick={() => handleSignUp(shift.id)}
                            disabled={loading === shift.id}
                          >
                            {loading === shift.id ? '...' : 'Sign Up'}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
```

**Step 5: Create member shifts page**

```typescript
// src/app/(portal)/member/shifts/page.tsx
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { MyShifts } from '@/components/shifts/my-shifts';
import { AvailableShifts } from '@/components/shifts/available-shifts';
import { SheltermateSuggestions } from '@/components/shifts/sheltermate-suggestions';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';

export default async function MemberShiftsPage() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: member } = await supabase
    .from('members')
    .select('id, arrival_date, departure_date, status')
    .eq('auth_user_id', user.id)
    .single();

  if (!member) redirect('/apply');

  const year = new Date().getFullYear();

  // Get member's current signups
  const { data: mySignups } = await supabase
    .from('shift_signups')
    .select(`
      id,
      status,
      shift:shifts(
        id,
        shift_date,
        start_time,
        end_time,
        shift_type:shift_types(name)
      )
    `)
    .eq('member_id', member.id);

  // Get all available shifts
  const { data: allShifts } = await supabase
    .from('shifts')
    .select(`
      id,
      shift_date,
      start_time,
      end_time,
      max_slots,
      shift_type:shift_types(name),
      shift_signups(count)
    `)
    .eq('year', year)
    .gte('shift_date', new Date().toISOString().split('T')[0]);

  // Get sheltermate/podmate signups for suggestions
  const { data: shelterAssignment } = await supabase
    .from('shelter_assignments')
    .select('shelter:shelters(id, pod_id)')
    .eq('member_id', member.id)
    .single();

  let sheltermateSuggestions: any[] = [];

  if (shelterAssignment?.shelter) {
    // Get shifts that sheltermates or podmates are signed up for
    const { data: neighborSignups } = await supabase
      .from('shift_signups')
      .select(`
        shift_id,
        member:members!inner(
          id,
          name,
          shelter_assignments!inner(
            shelter:shelters!inner(id, pod_id)
          )
        ),
        shift:shifts!inner(
          id,
          shift_date,
          start_time,
          shift_type:shift_types(name)
        )
      `)
      .neq('member_id', member.id)
      .gte('shift.shift_date', new Date().toISOString().split('T')[0]);

    // Filter to sheltermates/podmates
    sheltermateSuggestions = (neighborSignups || [])
      .filter((s: any) => {
        const memberShelter = s.member?.shelter_assignments?.[0]?.shelter;
        if (!memberShelter) return false;
        // Same shelter
        if (memberShelter.id === shelterAssignment.shelter.id) return true;
        // Same pod
        if (memberShelter.pod_id && memberShelter.pod_id === shelterAssignment.shelter.pod_id) return true;
        return false;
      })
      .map((s: any) => ({
        shift_id: s.shift_id,
        shift_type_name: s.shift?.shift_type?.name || 'Unknown',
        shift_date: s.shift?.shift_date,
        start_time: s.shift?.start_time,
        member_name: s.member?.name || 'Unknown',
        relationship: s.member?.shelter_assignments?.[0]?.shelter?.id === shelterAssignment.shelter.id
          ? 'sheltermate'
          : 'podmate',
      }));
  }

  const myShifts = mySignups?.map(s => ({
    signup_id: s.id,
    shift_id: s.shift?.id || '',
    shift_type_name: s.shift?.shift_type?.name || 'Unknown',
    shift_date: s.shift?.shift_date || '',
    start_time: s.shift?.start_time || '',
    end_time: s.shift?.end_time || '',
    status: s.status,
  })) || [];

  const signedUpShiftIds = new Set(myShifts.map(s => s.shift_id));

  const availableShifts = (allShifts || [])
    .filter(s => !signedUpShiftIds.has(s.id))
    .map(s => {
      const shiftDate = new Date(s.shift_date);
      const isEligible = member.arrival_date && member.departure_date
        ? shiftDate >= new Date(member.arrival_date) && shiftDate <= new Date(member.departure_date)
        : true;

      return {
        id: s.id,
        shift_type_name: s.shift_type?.name || 'Unknown',
        shift_date: s.shift_date,
        start_time: s.start_time,
        end_time: s.end_time,
        max_slots: s.max_slots,
        current_signups: s.shift_signups?.[0]?.count || 0,
        is_eligible: isEligible && member.status === 'active',
      };
    });

  return (
    <div className="container py-6 space-y-6">
      <h1 className="text-2xl font-bold">Shifts</h1>

      {!member.arrival_date || !member.departure_date ? (
        <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4">
          <p className="text-sm">
            Please set your arrival and departure dates in your profile to see which shifts you're eligible for.
          </p>
        </div>
      ) : null}

      <Tabs defaultValue="available">
        <TabsList>
          <TabsTrigger value="available">Available Shifts</TabsTrigger>
          <TabsTrigger value="my-shifts">My Shifts ({myShifts.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="available" className="space-y-6">
          <SheltermateSuggestions
            suggestions={sheltermateSuggestions}
            onSignUp={() => {}} // Client-side handled in component
          />
          <AvailableShifts
            shifts={availableShifts}
            arrivalDate={member.arrival_date}
            departureDate={member.departure_date}
          />
        </TabsContent>

        <TabsContent value="my-shifts">
          <MyShifts shifts={myShifts} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
```

**Step 6: Commit**

```bash
git add src/app/\(portal\)/member/shifts src/components/shifts
git commit -m "feat: add member shift signup with sheltermate suggestions"
```

---

## Task 3: Document Management

**Files:**
- Create: `src/app/(portal)/admin/documents/page.tsx`
- Create: `src/app/(portal)/admin/documents/actions.ts`
- Create: `src/components/admin/documents-table.tsx`
- Create: `src/components/admin/upload-document-dialog.tsx`

**Step 1: Create document admin actions**

```typescript
// src/app/(portal)/admin/documents/actions.ts
'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

export async function createDocument(formData: FormData) {
  const supabase = await createClient();

  const name = formData.get('name') as string;
  const description = formData.get('description') as string;
  const documentType = formData.get('document_type') as string;
  const deadline = formData.get('deadline') as string || null;
  const file = formData.get('file') as File | null;
  const year = new Date().getFullYear();

  let filePath: string | null = null;

  // Upload file to Supabase Storage if provided
  if (file && file.size > 0) {
    const fileName = `${year}/${Date.now()}-${file.name}`;
    const { data: uploadData, error: uploadError } = await supabase.storage
      .from('documents')
      .upload(fileName, file);

    if (uploadError) return { error: uploadError.message };
    filePath = uploadData.path;
  }

  const { error } = await supabase
    .from('documents')
    .insert({
      name,
      description,
      document_type: documentType,
      deadline,
      file_path: filePath,
      year,
    });

  if (error) return { error: error.message };

  revalidatePath('/admin/documents');
  return { success: true };
}

export async function toggleDocumentActive(id: string, isActive: boolean) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('documents')
    .update({ is_active: isActive })
    .eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/admin/documents');
  return { success: true };
}

export async function deleteDocument(id: string) {
  const supabase = await createClient();

  // Get file path first
  const { data: doc } = await supabase
    .from('documents')
    .select('file_path')
    .eq('id', id)
    .single();

  // Delete from storage if exists
  if (doc?.file_path) {
    await supabase.storage.from('documents').remove([doc.file_path]);
  }

  // Delete signatures
  await supabase
    .from('document_signatures')
    .delete()
    .eq('document_id', id);

  // Delete reminders
  await supabase
    .from('document_reminders')
    .delete()
    .eq('document_id', id);

  // Delete document
  const { error } = await supabase
    .from('documents')
    .delete()
    .eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/admin/documents');
  return { success: true };
}
```

**Step 2: Create upload document dialog**

```typescript
// src/components/admin/upload-document-dialog.tsx
'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { createDocument } from '@/app/(portal)/admin/documents/actions';

export function UploadDocumentDialog() {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(formData: FormData) {
    setLoading(true);
    const result = await createDocument(formData);
    setLoading(false);
    if (result.success) {
      setOpen(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>Upload Document</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Upload Document</DialogTitle>
        </DialogHeader>
        <form action={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="name">Document Name</Label>
            <Input id="name" name="name" required />
          </div>

          <div className="space-y-2">
            <Label htmlFor="description">Description</Label>
            <Textarea id="description" name="description" rows={2} />
          </div>

          <div className="space-y-2">
            <Label>Document Type</Label>
            <Select name="document_type" defaultValue="resource">
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="required">Required (must sign)</SelectItem>
                <SelectItem value="resource">Resource (view only)</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="deadline">Deadline (for required docs)</Label>
            <Input id="deadline" name="deadline" type="date" />
          </div>

          <div className="space-y-2">
            <Label htmlFor="file">File (PDF recommended)</Label>
            <Input id="file" name="file" type="file" accept=".pdf,.doc,.docx" />
          </div>

          <Button type="submit" disabled={loading} className="w-full">
            {loading ? 'Uploading...' : 'Upload'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
```

**Step 3: Create documents table component**

```typescript
// src/components/admin/documents-table.tsx
'use client';

import { useState } from 'react';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import { toggleDocumentActive, deleteDocument } from '@/app/(portal)/admin/documents/actions';

interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  is_active: boolean;
  signed_count: number;
  total_members: number;
}

interface DocumentsTableProps {
  documents: Document[];
}

export function DocumentsTable({ documents }: DocumentsTableProps) {
  const [loading, setLoading] = useState<string | null>(null);

  async function handleToggle(id: string, isActive: boolean) {
    setLoading(id);
    await toggleDocumentActive(id, isActive);
    setLoading(null);
  }

  async function handleDelete(id: string) {
    if (!confirm('Delete this document? This cannot be undone.')) return;
    setLoading(id);
    await deleteDocument(id);
    setLoading(null);
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Document</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Deadline</TableHead>
          <TableHead>Signatures</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Actions</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {documents.map((doc) => {
          const signedPercent = doc.total_members > 0
            ? (doc.signed_count / doc.total_members) * 100
            : 0;

          return (
            <TableRow key={doc.id}>
              <TableCell>
                <div>
                  <p className="font-medium">{doc.name}</p>
                  {doc.description && (
                    <p className="text-sm text-muted-foreground">{doc.description}</p>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <Badge variant={doc.document_type === 'required' ? 'default' : 'outline'}>
                  {doc.document_type}
                </Badge>
              </TableCell>
              <TableCell>
                {doc.deadline
                  ? new Date(doc.deadline).toLocaleDateString()
                  : '-'}
              </TableCell>
              <TableCell>
                {doc.document_type === 'required' ? (
                  <div className="w-32 space-y-1">
                    <Progress value={signedPercent} className="h-2" />
                    <p className="text-xs text-muted-foreground">
                      {doc.signed_count}/{doc.total_members}
                    </p>
                  </div>
                ) : (
                  '-'
                )}
              </TableCell>
              <TableCell>
                <Badge variant={doc.is_active ? 'default' : 'secondary'}>
                  {doc.is_active ? 'Active' : 'Inactive'}
                </Badge>
              </TableCell>
              <TableCell>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => handleToggle(doc.id, !doc.is_active)}
                    disabled={loading === doc.id}
                  >
                    {doc.is_active ? 'Deactivate' : 'Activate'}
                  </Button>
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => handleDelete(doc.id)}
                    disabled={loading === doc.id}
                  >
                    Delete
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
```

**Step 4: Create admin documents page**

```typescript
// src/app/(portal)/admin/documents/page.tsx
import { createClient } from '@/lib/supabase/server';
import { DocumentsTable } from '@/components/admin/documents-table';
import { UploadDocumentDialog } from '@/components/admin/upload-document-dialog';

export default async function AdminDocumentsPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get documents with signature counts
  const { data: documents } = await supabase
    .from('documents')
    .select(`
      id,
      name,
      description,
      document_type,
      deadline,
      is_active,
      document_signatures(count)
    `)
    .eq('year', year)
    .order('created_at', { ascending: false });

  // Get total active members count
  const { count: totalMembers } = await supabase
    .from('members')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'active');

  const transformedDocuments = documents?.map(d => ({
    id: d.id,
    name: d.name,
    description: d.description,
    document_type: d.document_type,
    deadline: d.deadline,
    is_active: d.is_active,
    signed_count: d.document_signatures?.[0]?.count || 0,
    total_members: totalMembers || 0,
  })) || [];

  return (
    <div className="container py-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Documents</h1>
        <UploadDocumentDialog />
      </div>

      <DocumentsTable documents={transformedDocuments} />
    </div>
  );
}
```

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/documents src/components/admin/documents-table.tsx src/components/admin/upload-document-dialog.tsx
git commit -m "feat: add admin document management with upload and signature tracking"
```

---

## Task 4: Member Document Hub

**Files:**
- Create: `src/app/(portal)/member/documents/page.tsx`
- Create: `src/app/(portal)/member/documents/actions.ts`
- Create: `src/components/documents/document-list.tsx`
- Create: `src/components/documents/sign-document-dialog.tsx`

**Step 1: Create member document actions**

```typescript
// src/app/(portal)/member/documents/actions.ts
'use server';

import { createClient } from '@/lib/supabase/server';
import { headers } from 'next/headers';
import { revalidatePath } from 'next/cache';

export async function signDocument(documentId: string) {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated' };

  const { data: member } = await supabase
    .from('members')
    .select('id')
    .eq('auth_user_id', user.id)
    .single();

  if (!member) return { error: 'Member not found' };

  // Check not already signed
  const { data: existing } = await supabase
    .from('document_signatures')
    .select('id')
    .eq('document_id', documentId)
    .eq('member_id', member.id)
    .single();

  if (existing) return { error: 'Already signed' };

  // Get IP address for audit
  const headersList = await headers();
  const ip = headersList.get('x-forwarded-for')?.split(',')[0] || 'unknown';

  const { error } = await supabase
    .from('document_signatures')
    .insert({
      document_id: documentId,
      member_id: member.id,
      ip_address: ip,
    });

  if (error) return { error: error.message };

  revalidatePath('/member/documents');
  return { success: true };
}

export async function getDocumentDownloadUrl(filePath: string) {
  const supabase = await createClient();

  const { data, error } = await supabase.storage
    .from('documents')
    .createSignedUrl(filePath, 60); // 60 second expiry

  if (error) return { error: error.message };
  return { url: data.signedUrl };
}
```

**Step 2: Create sign document dialog**

```typescript
// src/components/documents/sign-document-dialog.tsx
'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { signDocument } from '@/app/(portal)/member/documents/actions';

interface SignDocumentDialogProps {
  document: {
    id: string;
    name: string;
    description: string | null;
  };
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SignDocumentDialog({ document, open, onOpenChange }: SignDocumentDialogProps) {
  const [agreed, setAgreed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSign() {
    setLoading(true);
    setError(null);
    const result = await signDocument(document.id);
    setLoading(false);

    if (result.error) {
      setError(result.error);
    } else {
      onOpenChange(false);
      setAgreed(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Sign Document</DialogTitle>
          <DialogDescription>
            You are about to sign: {document.name}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {document.description && (
            <p className="text-sm text-muted-foreground">{document.description}</p>
          )}

          {error && (
            <div className="bg-destructive/10 text-destructive p-3 rounded text-sm">
              {error}
            </div>
          )}

          <div className="flex items-start gap-3">
            <Checkbox
              id="agree"
              checked={agreed}
              onCheckedChange={(checked) => setAgreed(checked as boolean)}
            />
            <label htmlFor="agree" className="text-sm">
              I have read and agree to the terms of this document. I understand that
              my electronic signature is legally binding.
            </label>
          </div>

          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="flex-1"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSign}
              disabled={!agreed || loading}
              className="flex-1"
            >
              {loading ? 'Signing...' : 'Sign Document'}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
```

**Step 3: Create document list component**

```typescript
// src/components/documents/document-list.tsx
'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { SignDocumentDialog } from './sign-document-dialog';
import { getDocumentDownloadUrl } from '@/app/(portal)/member/documents/actions';
import { FileText, CheckCircle, Download } from 'lucide-react';

interface Document {
  id: string;
  name: string;
  description: string | null;
  document_type: string;
  deadline: string | null;
  file_path: string | null;
  is_signed: boolean;
  signed_at: string | null;
}

interface DocumentListProps {
  requiredDocuments: Document[];
  resourceDocuments: Document[];
}

export function DocumentList({ requiredDocuments, resourceDocuments }: DocumentListProps) {
  const [signingDoc, setSigningDoc] = useState<Document | null>(null);

  async function handleDownload(filePath: string) {
    const result = await getDocumentDownloadUrl(filePath);
    if (result.url) {
      window.open(result.url, '_blank');
    }
  }

  const unsignedRequired = requiredDocuments.filter(d => !d.is_signed);
  const signedRequired = requiredDocuments.filter(d => d.is_signed);

  return (
    <div className="space-y-8">
      {/* Required Documents */}
      <div>
        <h2 className="text-lg font-semibold mb-4">Required Documents</h2>

        {unsignedRequired.length > 0 && (
          <div className="bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg p-4 mb-4">
            <p className="text-sm font-medium">
              You have {unsignedRequired.length} document(s) pending signature.
            </p>
          </div>
        )}

        <div className="grid gap-4">
          {requiredDocuments.map((doc) => (
            <Card key={doc.id}>
              <CardContent className="flex items-center justify-between p-4">
                <div className="flex items-center gap-4">
                  {doc.is_signed ? (
                    <CheckCircle className="h-8 w-8 text-green-600" />
                  ) : (
                    <FileText className="h-8 w-8 text-muted-foreground" />
                  )}
                  <div>
                    <p className="font-medium">{doc.name}</p>
                    {doc.description && (
                      <p className="text-sm text-muted-foreground">{doc.description}</p>
                    )}
                    {doc.deadline && (
                      <p className="text-xs text-muted-foreground">
                        Due: {new Date(doc.deadline).toLocaleDateString()}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {doc.file_path && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleDownload(doc.file_path!)}
                    >
                      <Download className="h-4 w-4 mr-1" />
                      View
                    </Button>
                  )}

                  {doc.is_signed ? (
                    <Badge variant="default">
                      Signed {doc.signed_at && new Date(doc.signed_at).toLocaleDateString()}
                    </Badge>
                  ) : (
                    <Button size="sm" onClick={() => setSigningDoc(doc)}>
                      Sign Now
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      {/* Resource Documents */}
      {resourceDocuments.length > 0 && (
        <div>
          <h2 className="text-lg font-semibold mb-4">Resources</h2>
          <div className="grid gap-4">
            {resourceDocuments.map((doc) => (
              <Card key={doc.id}>
                <CardContent className="flex items-center justify-between p-4">
                  <div className="flex items-center gap-4">
                    <FileText className="h-8 w-8 text-muted-foreground" />
                    <div>
                      <p className="font-medium">{doc.name}</p>
                      {doc.description && (
                        <p className="text-sm text-muted-foreground">{doc.description}</p>
                      )}
                    </div>
                  </div>

                  {doc.file_path && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleDownload(doc.file_path!)}
                    >
                      <Download className="h-4 w-4 mr-1" />
                      Download
                    </Button>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      )}

      {signingDoc && (
        <SignDocumentDialog
          document={signingDoc}
          open={!!signingDoc}
          onOpenChange={(open) => !open && setSigningDoc(null)}
        />
      )}
    </div>
  );
}
```

**Step 4: Create member documents page**

```typescript
// src/app/(portal)/member/documents/page.tsx
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { DocumentList } from '@/components/documents/document-list';

export default async function MemberDocumentsPage() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: member } = await supabase
    .from('members')
    .select('id')
    .eq('auth_user_id', user.id)
    .single();

  if (!member) redirect('/apply');

  const year = new Date().getFullYear();

  // Get all active documents
  const { data: documents } = await supabase
    .from('documents')
    .select(`
      id,
      name,
      description,
      document_type,
      deadline,
      file_path,
      document_signatures!left(
        id,
        signed_at,
        member_id
      )
    `)
    .eq('year', year)
    .eq('is_active', true)
    .order('document_type', { ascending: false });

  const transformedDocuments = documents?.map(d => {
    const signature = d.document_signatures?.find(
      (s: any) => s.member_id === member.id
    );

    return {
      id: d.id,
      name: d.name,
      description: d.description,
      document_type: d.document_type,
      deadline: d.deadline,
      file_path: d.file_path,
      is_signed: !!signature,
      signed_at: signature?.signed_at || null,
    };
  }) || [];

  const requiredDocuments = transformedDocuments.filter(d => d.document_type === 'required');
  const resourceDocuments = transformedDocuments.filter(d => d.document_type === 'resource');

  return (
    <div className="container py-6 space-y-6">
      <h1 className="text-2xl font-bold">Documents</h1>
      <DocumentList
        requiredDocuments={requiredDocuments}
        resourceDocuments={resourceDocuments}
      />
    </div>
  );
}
```

**Step 5: Commit**

```bash
git add src/app/\(portal\)/member/documents src/components/documents
git commit -m "feat: add member document hub with signature tracking"
```

---

## Task 5: Important Dates Management

**Files:**
- Create: `src/app/(portal)/admin/settings/dates/page.tsx`
- Create: `src/app/(portal)/admin/settings/dates/actions.ts`
- Create: `src/components/dashboard/important-dates-widget.tsx`

**Step 1: Create important dates actions**

```typescript
// src/app/(portal)/admin/settings/dates/actions.ts
'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

export async function createImportantDate(formData: FormData) {
  const supabase = await createClient();

  const title = formData.get('title') as string;
  const description = formData.get('description') as string;
  const date = formData.get('date') as string;
  const category = formData.get('category') as string;
  const notifyDays = formData.get('notify_days') as string;
  const year = new Date().getFullYear();

  const notifyDaysBefore = notifyDays
    ? notifyDays.split(',').map(d => parseInt(d.trim())).filter(n => !isNaN(n))
    : [];

  const { error } = await supabase
    .from('important_dates')
    .insert({
      title,
      description,
      date,
      category,
      notify_days_before: notifyDaysBefore,
      year,
    });

  if (error) return { error: error.message };

  revalidatePath('/admin/settings/dates');
  return { success: true };
}

export async function updateImportantDate(id: string, formData: FormData) {
  const supabase = await createClient();

  const title = formData.get('title') as string;
  const description = formData.get('description') as string;
  const date = formData.get('date') as string;
  const category = formData.get('category') as string;
  const isVisible = formData.get('is_visible') === 'true';

  const { error } = await supabase
    .from('important_dates')
    .update({ title, description, date, category, is_visible: isVisible })
    .eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/admin/settings/dates');
  return { success: true };
}

export async function deleteImportantDate(id: string) {
  const supabase = await createClient();

  const { error } = await supabase
    .from('important_dates')
    .delete()
    .eq('id', id);

  if (error) return { error: error.message };

  revalidatePath('/admin/settings/dates');
  return { success: true };
}
```

**Step 2: Create important dates admin page**

```typescript
// src/app/(portal)/admin/settings/dates/page.tsx
import { createClient } from '@/lib/supabase/server';
import { createImportantDate, deleteImportantDate } from './actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';

export default async function AdminDatesPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: dates } = await supabase
    .from('important_dates')
    .select('*')
    .eq('year', year)
    .order('date', { ascending: true });

  const categoryColors: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
    dues: 'default',
    documents: 'secondary',
    tickets: 'destructive',
    event: 'outline',
  };

  return (
    <div className="container py-6 space-y-6">
      <h1 className="text-2xl font-bold">Important Dates</h1>

      <Card>
        <CardHeader>
          <CardTitle>Add New Date</CardTitle>
        </CardHeader>
        <CardContent>
          <form action={createImportantDate} className="grid md:grid-cols-5 gap-4">
            <div className="space-y-2">
              <Label htmlFor="title">Title</Label>
              <Input id="title" name="title" required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="date">Date</Label>
              <Input id="date" name="date" type="date" required />
            </div>
            <div className="space-y-2">
              <Label>Category</Label>
              <Select name="category" defaultValue="event">
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="dues">Dues</SelectItem>
                  <SelectItem value="documents">Documents</SelectItem>
                  <SelectItem value="tickets">Tickets</SelectItem>
                  <SelectItem value="event">Event</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="notify_days">Remind (days before)</Label>
              <Input id="notify_days" name="notify_days" placeholder="7, 3, 1" />
            </div>
            <div className="flex items-end">
              <Button type="submit">Add</Button>
            </div>
            <div className="md:col-span-5 space-y-2">
              <Label htmlFor="description">Description (optional)</Label>
              <Input id="description" name="description" />
            </div>
          </form>
        </CardContent>
      </Card>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Date</TableHead>
            <TableHead>Title</TableHead>
            <TableHead>Category</TableHead>
            <TableHead>Reminders</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {dates?.map((d) => (
            <TableRow key={d.id}>
              <TableCell>
                {new Date(d.date).toLocaleDateString('en-US', {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                })}
              </TableCell>
              <TableCell>
                <div>
                  <p className="font-medium">{d.title}</p>
                  {d.description && (
                    <p className="text-sm text-muted-foreground">{d.description}</p>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <Badge variant={categoryColors[d.category] || 'outline'}>
                  {d.category}
                </Badge>
              </TableCell>
              <TableCell className="text-sm text-muted-foreground">
                {d.notify_days_before?.join(', ') || '-'} days
              </TableCell>
              <TableCell>
                <form action={deleteImportantDate.bind(null, d.id)}>
                  <Button size="sm" variant="destructive" type="submit">
                    Delete
                  </Button>
                </form>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
```

**Step 3: Create important dates widget**

```typescript
// src/components/dashboard/important-dates-widget.tsx
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { CalendarDays } from 'lucide-react';

interface ImportantDate {
  id: string;
  title: string;
  description: string | null;
  date: string;
  category: string;
}

interface ImportantDatesWidgetProps {
  dates: ImportantDate[];
}

export function ImportantDatesWidget({ dates }: ImportantDatesWidgetProps) {
  const categoryColors: Record<string, 'default' | 'secondary' | 'destructive' | 'outline'> = {
    dues: 'default',
    documents: 'secondary',
    tickets: 'destructive',
    event: 'outline',
  };

  // Sort by date and filter to upcoming
  const upcomingDates = dates
    .filter(d => new Date(d.date) >= new Date())
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .slice(0, 5);

  if (upcomingDates.length === 0) {
    return null;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CalendarDays className="h-5 w-5" />
          Important Dates
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="space-y-4">
          {upcomingDates.map((d) => {
            const date = new Date(d.date);
            const daysUntil = Math.ceil(
              (date.getTime() - new Date().getTime()) / (1000 * 60 * 60 * 24)
            );

            return (
              <div key={d.id} className="flex items-start gap-4">
                <div className="text-center min-w-[50px]">
                  <p className="text-2xl font-bold">{date.getDate()}</p>
                  <p className="text-xs text-muted-foreground uppercase">
                    {date.toLocaleString('default', { month: 'short' })}
                  </p>
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <p className="font-medium">{d.title}</p>
                    <Badge variant={categoryColors[d.category] || 'outline'} className="text-xs">
                      {d.category}
                    </Badge>
                  </div>
                  {d.description && (
                    <p className="text-sm text-muted-foreground">{d.description}</p>
                  )}
                  <p className="text-xs text-muted-foreground mt-1">
                    {daysUntil === 0 ? 'Today' :
                     daysUntil === 1 ? 'Tomorrow' :
                     `In ${daysUntil} days`}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </CardContent>
    </Card>
  );
}
```

**Step 4: Commit**

```bash
git add src/app/\(portal\)/admin/settings/dates src/components/dashboard/important-dates-widget.tsx
git commit -m "feat: add important dates management and dashboard widget"
```

---

## Summary

Phase 5 implements:

1. **Shift Management** - Shift types, calendar view, admin creation
2. **Member Shift Signup** - Self-signup with eligibility checks, sheltermate suggestions
3. **Admin Documents** - Upload, track signatures, manage active status
4. **Member Document Hub** - View, download, sign required documents
5. **Important Dates** - Admin management with reminder scheduling, dashboard widget

The shift system enforces arrival/departure eligibility and suggests shifts where sheltermates/podmates are working. The document system tracks signatures with IP addresses for audit purposes and supports both required (must sign) and resource (view only) documents.
