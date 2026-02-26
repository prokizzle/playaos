# Phase 3: Applications & Interviews Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement the application form with referral autofill, admin application queue with manual approval gate, interview scheduling via Cal.com, and applicant status tracking.

**Architecture:** Public application form creates member record and application, referral codes pre-fill the referrer, admin queue with filters and bulk actions, Cal.com webhook for interview scheduling.

**Tech Stack:** React Server Components, Server Actions, Cal.com embed/webhook, Zod validation

---

## Task 1: Create Public Application Form

**Files:**
- Create: `src/app/(public)/apply/page.tsx`
- Create: `src/app/(public)/apply/actions.ts`
- Create: `src/app/(public)/apply/application-form.tsx`
- Create: `src/app/(public)/layout.tsx`

**Step 1: Create public layout**

Create `src/app/(public)/layout.tsx`:
```typescript
export default function PublicLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b">
        <div className="container py-4">
          <h1 className="text-xl font-bold">Waffles & House</h1>
        </div>
      </header>
      <main className="container py-8">
        {children}
      </main>
    </div>
  )
}
```

**Step 2: Create application actions**

Create `src/app/(public)/apply/actions.ts`:
```typescript
'use server'

import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { z } from 'zod'

const applicationSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address'),
  phone: z.string().optional(),
  referral_code: z.string().optional(),
  why_join: z.string().min(50, 'Please write at least 50 characters'),
  burning_man_experience: z.string().min(20, 'Please describe your experience'),
  shelter_type: z.enum(['shiftpod', 'tent', 'hexayurt', 'rv', 'other']),
  arrival_date: z.string(),
  departure_date: z.string(),
})

export type ApplicationFormData = z.infer<typeof applicationSchema>

export async function submitApplication(data: ApplicationFormData) {
  const supabase = await createClient()

  const validated = applicationSchema.safeParse(data)
  if (!validated.success) {
    return { error: validated.error.errors[0].message }
  }

  // Check if email already exists
  const { data: existingMember } = await supabase
    .from('members')
    .select('id, status')
    .eq('email', validated.data.email)
    .single()

  if (existingMember) {
    if (existingMember.status !== 'registered') {
      return { error: 'An application already exists for this email' }
    }
  }

  // Look up referrer by code
  let referredByMemberId: string | null = null
  if (validated.data.referral_code) {
    const { data: referrer } = await supabase
      .from('members')
      .select('id')
      .eq('referral_code', validated.data.referral_code)
      .single()

    if (referrer) {
      referredByMemberId = referrer.id
    }
  }

  const currentYear = new Date().getFullYear()

  // Create or update member
  let memberId: string

  if (existingMember) {
    memberId = existingMember.id
    await supabase
      .from('members')
      .update({
        name: validated.data.name,
        phone: validated.data.phone,
        arrival_date: validated.data.arrival_date,
        departure_date: validated.data.departure_date,
        status: 'pending',
        is_attending_this_year: true,
      })
      .eq('id', memberId)
  } else {
    const { data: newMember, error: memberError } = await supabase
      .from('members')
      .insert({
        name: validated.data.name,
        email: validated.data.email,
        phone: validated.data.phone,
        arrival_date: validated.data.arrival_date,
        departure_date: validated.data.departure_date,
        status: 'pending',
        role: 'applicant',
        is_attending_this_year: true,
      })
      .select('id')
      .single()

    if (memberError || !newMember) {
      return { error: 'Failed to create member record' }
    }

    memberId = newMember.id
  }

  // Create application
  const { error: appError } = await supabase
    .from('applications')
    .insert({
      member_id: memberId,
      year: currentYear,
      why_join: validated.data.why_join,
      burning_man_experience: validated.data.burning_man_experience,
      referred_by_member_id: referredByMemberId,
      status: 'pending',
    })

  if (appError) {
    return { error: 'Failed to create application' }
  }

  redirect('/apply/submitted')
}

export async function getReferrerByCode(code: string) {
  const supabase = await createClient()

  const { data: referrer } = await supabase
    .from('members')
    .select('id, name')
    .eq('referral_code', code)
    .eq('role', 'member')
    .single()

  if (referrer) {
    // Return display name (first name + last initial)
    const nameParts = referrer.name.split(' ')
    const displayName = nameParts.length > 1
      ? `${nameParts[0]} ${nameParts[nameParts.length - 1][0]}.`
      : nameParts[0]

    return { id: referrer.id, displayName }
  }

  return null
}

export async function searchMembers(query: string) {
  if (query.length < 2) return []

  const supabase = await createClient()

  const { data: members } = await supabase
    .from('members')
    .select('id, name')
    .in('role', ['member', 'admin'])
    .ilike('name', `%${query}%`)
    .limit(5)

  return members?.map((m) => {
    const nameParts = m.name.split(' ')
    const displayName = nameParts.length > 1
      ? `${nameParts[0]} ${nameParts[nameParts.length - 1][0]}.`
      : nameParts[0]
    return { id: m.id, displayName }
  }) || []
}
```

**Step 3: Create application form component**

Create `src/app/(public)/apply/application-form.tsx`:
```typescript
'use client'

import { useState, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { useSearchParams } from 'next/navigation'
import { submitApplication, getReferrerByCode, searchMembers, type ApplicationFormData } from './actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { X, Search, Loader2 } from 'lucide-react'

const shelterTypes = [
  { value: 'shiftpod', label: 'Shiftpod' },
  { value: 'tent', label: 'Tent' },
  { value: 'hexayurt', label: 'Hexayurt' },
  { value: 'rv', label: 'RV' },
  { value: 'other', label: 'Other' },
]

export function ApplicationForm() {
  const searchParams = useSearchParams()
  const refCode = searchParams.get('ref')

  const [error, setError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [referrer, setReferrer] = useState<{ id: string; displayName: string } | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchResults, setSearchResults] = useState<{ id: string; displayName: string }[]>([])
  const [isSearching, setIsSearching] = useState(false)

  const form = useForm<ApplicationFormData>({
    defaultValues: {
      name: '',
      email: '',
      phone: '',
      referral_code: refCode || '',
      why_join: '',
      burning_man_experience: '',
      shelter_type: undefined,
      arrival_date: '',
      departure_date: '',
    },
  })

  // Look up referrer from URL param
  useEffect(() => {
    async function lookupReferrer() {
      if (refCode) {
        const result = await getReferrerByCode(refCode)
        if (result) {
          setReferrer(result)
        }
      }
    }
    lookupReferrer()
  }, [refCode])

  // Search for members
  useEffect(() => {
    async function search() {
      if (searchQuery.length < 2) {
        setSearchResults([])
        return
      }

      setIsSearching(true)
      const results = await searchMembers(searchQuery)
      setSearchResults(results)
      setIsSearching(false)
    }

    const debounce = setTimeout(search, 300)
    return () => clearTimeout(debounce)
  }, [searchQuery])

  async function onSubmit(data: ApplicationFormData) {
    setIsSubmitting(true)
    setError(null)

    // Add referrer info if selected
    if (referrer) {
      data.referral_code = refCode || ''
    }

    const result = await submitApplication(data)

    if (result?.error) {
      setError(result.error)
      setIsSubmitting(false)
    }
  }

  function selectReferrer(member: { id: string; displayName: string }) {
    setReferrer(member)
    setSearchQuery('')
    setSearchResults([])
  }

  function clearReferrer() {
    setReferrer(null)
    form.setValue('referral_code', '')
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Contact Information</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="name">Full Name *</Label>
              <Input id="name" {...form.register('name', { required: true })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="email">Email *</Label>
              <Input id="email" type="email" {...form.register('email', { required: true })} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="phone">Phone</Label>
            <Input id="phone" type="tel" {...form.register('phone')} />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Referral</CardTitle>
          <CardDescription>Who referred you to Waffles & House?</CardDescription>
        </CardHeader>
        <CardContent>
          {referrer ? (
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="text-base py-1 px-3">
                Referred by {referrer.displayName}
              </Badge>
              <Button type="button" variant="ghost" size="sm" onClick={clearReferrer}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search for a member..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9"
                />
                {isSearching && (
                  <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin" />
                )}
              </div>
              {searchResults.length > 0 && (
                <div className="border rounded-md divide-y">
                  {searchResults.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      className="w-full px-3 py-2 text-left hover:bg-muted"
                      onClick={() => selectReferrer(member)}
                    >
                      {member.displayName}
                    </button>
                  ))}
                </div>
              )}
              <p className="text-sm text-muted-foreground">
                No referral? That&apos;s okay, you can still apply.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>About You</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="why_join">Why do you want to join Waffles & House? *</Label>
            <Textarea
              id="why_join"
              rows={4}
              placeholder="Tell us about yourself and why you want to be part of our camp..."
              {...form.register('why_join', { required: true })}
            />
            <p className="text-sm text-muted-foreground">Minimum 50 characters</p>
          </div>
          <div className="space-y-2">
            <Label htmlFor="burning_man_experience">Burning Man Experience *</Label>
            <Textarea
              id="burning_man_experience"
              rows={3}
              placeholder="Have you been to Burning Man before? Other burns?"
              {...form.register('burning_man_experience', { required: true })}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Logistics</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label>Shelter Type *</Label>
            <Select
              value={form.watch('shelter_type')}
              onValueChange={(value) => form.setValue('shelter_type', value as any)}
            >
              <SelectTrigger>
                <SelectValue placeholder="Select shelter type" />
              </SelectTrigger>
              <SelectContent>
                {shelterTypes.map((type) => (
                  <SelectItem key={type.value} value={type.value}>
                    {type.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="arrival_date">Planned Arrival *</Label>
              <Input id="arrival_date" type="date" {...form.register('arrival_date', { required: true })} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="departure_date">Planned Departure *</Label>
              <Input id="departure_date" type="date" {...form.register('departure_date', { required: true })} />
            </div>
          </div>
        </CardContent>
      </Card>

      <Button type="submit" size="lg" disabled={isSubmitting}>
        {isSubmitting ? 'Submitting...' : 'Submit Application'}
      </Button>
    </form>
  )
}
```

**Step 4: Create application page**

Create `src/app/(public)/apply/page.tsx`:
```typescript
import { Suspense } from 'react'
import { ApplicationForm } from './application-form'

export default function ApplyPage() {
  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl font-bold mb-2">Apply to Waffles & House</h1>
        <p className="text-muted-foreground">
          Join our community for Burning Man 2026
        </p>
      </div>

      <Suspense fallback={<div>Loading...</div>}>
        <ApplicationForm />
      </Suspense>
    </div>
  )
}
```

**Step 5: Create submitted page**

Create `src/app/(public)/apply/submitted/page.tsx`:
```typescript
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { CheckCircle } from 'lucide-react'

export default function SubmittedPage() {
  return (
    <div className="max-w-md mx-auto">
      <Card>
        <CardHeader className="text-center">
          <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-green-100">
            <CheckCircle className="h-6 w-6 text-green-600" />
          </div>
          <CardTitle>Application Submitted!</CardTitle>
          <CardDescription>
            Thanks for applying to Waffles & House
          </CardDescription>
        </CardHeader>
        <CardContent className="text-center text-sm text-muted-foreground space-y-4">
          <p>
            Our team will review your application and reach out to schedule an interview.
          </p>
          <p>
            You&apos;ll receive an email at the address you provided with next steps.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
```

**Step 6: Verify application form works**

```bash
pnpm dev
```

Navigate to http://localhost:3000/apply and http://localhost:3000/apply?ref=testcode

Expected: Form displays, referral pre-fills if valid code

**Step 7: Commit**

```bash
git add -A
git commit -m "feat: add public application form

- Application form with validation
- Referral autofill from URL param
- Member search for referrer selection
- Submitted confirmation page

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 2: Create Admin Application Queue

**Files:**
- Create: `src/app/(portal)/admin/applications/page.tsx`
- Create: `src/app/(portal)/admin/applications/actions.ts`
- Create: `src/app/(portal)/admin/applications/application-table.tsx`
- Create: `src/app/(portal)/admin/layout.tsx`
- Create: `src/components/admin-nav.tsx`

**Step 1: Create admin navigation**

Create `src/components/admin-nav.tsx`:
```typescript
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  Users,
  ClipboardList,
  Home,
  Calendar,
  FileText,
  Mail,
  Settings,
} from 'lucide-react'

const navItems = [
  { href: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/applications', label: 'Applications', icon: ClipboardList },
  { href: '/admin/members', label: 'Members', icon: Users },
  { href: '/admin/shelters', label: 'Shelters', icon: Home },
  { href: '/admin/shifts', label: 'Shifts', icon: Calendar },
  { href: '/admin/documents', label: 'Documents', icon: FileText },
  { href: '/admin/email', label: 'Email', icon: Mail },
  { href: '/admin/settings', label: 'Settings', icon: Settings },
]

export function AdminNav() {
  const pathname = usePathname()

  return (
    <nav className="flex flex-col gap-1">
      {navItems.map((item) => {
        const Icon = item.icon
        const isActive = pathname.startsWith(item.href)

        return (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'flex items-center gap-3 rounded-lg px-3 py-2 text-sm transition-colors',
              isActive
                ? 'bg-primary text-primary-foreground'
                : 'text-muted-foreground hover:bg-muted hover:text-foreground'
            )}
          >
            <Icon className="h-4 w-4" />
            {item.label}
          </Link>
        )
      })}
    </nav>
  )
}
```

**Step 2: Create admin layout**

Create `src/app/(portal)/admin/layout.tsx`:
```typescript
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { AdminNav } from '@/components/admin-nav'
import { Button } from '@/components/ui/button'
import { LogOut, User } from 'lucide-react'

async function signOut() {
  'use server'
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: member } = await supabase
    .from('members')
    .select('name, email, role')
    .eq('auth_user_id', user.id)
    .single()

  if (!member || member.role !== 'admin') {
    redirect('/member/dashboard')
  }

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="w-64 border-r bg-muted/30 p-4">
        <div className="mb-8">
          <h1 className="text-xl font-bold">W&H Admin</h1>
          <p className="text-sm text-muted-foreground">{member.name}</p>
        </div>

        <AdminNav />

        <div className="mt-8 pt-4 border-t">
          <Button variant="outline" asChild className="w-full mb-2">
            <a href="/member/dashboard">
              <User className="mr-2 h-4 w-4" />
              Member View
            </a>
          </Button>
        </div>

        <form action={signOut} className="mt-auto pt-4">
          <Button variant="ghost" className="w-full justify-start" type="submit">
            <LogOut className="mr-2 h-4 w-4" />
            Sign Out
          </Button>
        </form>
      </aside>

      {/* Main content */}
      <main className="flex-1 p-8">
        {children}
      </main>
    </div>
  )
}
```

**Step 3: Create application actions**

Create `src/app/(portal)/admin/applications/actions.ts`:
```typescript
'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'

export async function getApplications(status?: string) {
  const supabase = await createClient()

  let query = supabase
    .from('applications')
    .select(`
      *,
      member:members(id, name, email, phone, arrival_date, departure_date),
      referred_by:members!applications_referred_by_member_id_fkey(id, name)
    `)
    .eq('year', new Date().getFullYear())
    .order('created_at', { ascending: false })

  if (status && status !== 'all') {
    query = query.eq('status', status)
  }

  const { data, error } = await query

  if (error) {
    console.error('Error fetching applications:', error)
    return []
  }

  return data
}

export async function sendInterviewInvite(applicationId: string) {
  const supabase = await createClient()

  // Get application and member info
  const { data: application } = await supabase
    .from('applications')
    .select('*, member:members(name, email)')
    .eq('id', applicationId)
    .single()

  if (!application) {
    return { error: 'Application not found' }
  }

  // Update application status
  const { error } = await supabase
    .from('applications')
    .update({
      status: 'invite_sent',
      reviewed_at: new Date().toISOString(),
    })
    .eq('id', applicationId)

  if (error) {
    return { error: error.message }
  }

  // Update member status
  await supabase
    .from('members')
    .update({ status: 'invite_sent' })
    .eq('id', application.member_id)

  // TODO: Send email with Cal.com link

  revalidatePath('/admin/applications')
  return { success: true }
}

export async function approveApplication(applicationId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Not authenticated' }
  }

  const { data: admin } = await supabase
    .from('members')
    .select('id')
    .eq('auth_user_id', user.id)
    .single()

  const { data: application } = await supabase
    .from('applications')
    .select('member_id')
    .eq('id', applicationId)
    .single()

  if (!application) {
    return { error: 'Application not found' }
  }

  // Update application
  const { error } = await supabase
    .from('applications')
    .update({
      status: 'approved',
      decision: 'approved',
      decision_made_by: admin?.id,
      decision_made_at: new Date().toISOString(),
    })
    .eq('id', applicationId)

  if (error) {
    return { error: error.message }
  }

  // Update member status
  await supabase
    .from('members')
    .update({ status: 'approved', role: 'member' })
    .eq('id', application.member_id)

  // TODO: Send approval email with payment link

  revalidatePath('/admin/applications')
  return { success: true }
}

export async function rejectApplication(applicationId: string, reason: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Not authenticated' }
  }

  const { data: admin } = await supabase
    .from('members')
    .select('id')
    .eq('auth_user_id', user.id)
    .single()

  const { data: application } = await supabase
    .from('applications')
    .select('member_id')
    .eq('id', applicationId)
    .single()

  if (!application) {
    return { error: 'Application not found' }
  }

  const { error } = await supabase
    .from('applications')
    .update({
      status: 'rejected',
      decision: 'rejected',
      rejection_reason: reason,
      decision_made_by: admin?.id,
      decision_made_at: new Date().toISOString(),
    })
    .eq('id', applicationId)

  if (error) {
    return { error: error.message }
  }

  await supabase
    .from('members')
    .update({ status: 'rejected' })
    .eq('id', application.member_id)

  revalidatePath('/admin/applications')
  return { success: true }
}

export async function addInterviewNote(applicationId: string, note: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Not authenticated' }
  }

  const { data: admin } = await supabase
    .from('members')
    .select('id, name')
    .eq('auth_user_id', user.id)
    .single()

  const { data: application } = await supabase
    .from('applications')
    .select('interviewer_notes')
    .eq('id', applicationId)
    .single()

  if (!application) {
    return { error: 'Application not found' }
  }

  const existingNotes = (application.interviewer_notes as any[]) || []
  const newNote = {
    interviewer: admin?.name || 'Unknown',
    date: new Date().toISOString(),
    note,
  }

  const { error } = await supabase
    .from('applications')
    .update({
      interviewer_notes: [...existingNotes, newNote],
    })
    .eq('id', applicationId)

  if (error) {
    return { error: error.message }
  }

  revalidatePath('/admin/applications')
  return { success: true }
}
```

**Step 4: Create application table component**

Create `src/app/(portal)/admin/applications/application-table.tsx`:
```typescript
'use client'

import { useState } from 'react'
import { sendInterviewInvite, approveApplication, rejectApplication, addInterviewNote } from './actions'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { MoreHorizontal, Send, Check, X, MessageSquare } from 'lucide-react'
import { formatDistanceToNow } from 'date-fns'

interface Application {
  id: string
  status: string
  why_join: string
  burning_man_experience: string
  interviewer_notes: any[]
  created_at: string
  member: {
    id: string
    name: string
    email: string
    phone: string | null
    arrival_date: string | null
    departure_date: string | null
  }
  referred_by: {
    id: string
    name: string
  } | null
}

const statusColors: Record<string, string> = {
  pending: 'bg-yellow-100 text-yellow-800',
  invite_sent: 'bg-blue-100 text-blue-800',
  interview_scheduled: 'bg-purple-100 text-purple-800',
  interviewed: 'bg-indigo-100 text-indigo-800',
  approved: 'bg-green-100 text-green-800',
  rejected: 'bg-red-100 text-red-800',
}

export function ApplicationTable({ applications }: { applications: Application[] }) {
  const [selectedApp, setSelectedApp] = useState<Application | null>(null)
  const [noteText, setNoteText] = useState('')
  const [rejectReason, setRejectReason] = useState('')
  const [isNoteOpen, setIsNoteOpen] = useState(false)
  const [isRejectOpen, setIsRejectOpen] = useState(false)

  async function handleSendInvite(id: string) {
    await sendInterviewInvite(id)
  }

  async function handleApprove(id: string) {
    await approveApplication(id)
  }

  async function handleReject() {
    if (selectedApp && rejectReason) {
      await rejectApplication(selectedApp.id, rejectReason)
      setIsRejectOpen(false)
      setRejectReason('')
    }
  }

  async function handleAddNote() {
    if (selectedApp && noteText) {
      await addInterviewNote(selectedApp.id, noteText)
      setIsNoteOpen(false)
      setNoteText('')
    }
  }

  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Applicant</TableHead>
            <TableHead>Referred By</TableHead>
            <TableHead>Applied</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Actions</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {applications.map((app) => (
            <TableRow key={app.id}>
              <TableCell>
                <div>
                  <div className="font-medium">{app.member.name}</div>
                  <div className="text-sm text-muted-foreground">{app.member.email}</div>
                </div>
              </TableCell>
              <TableCell>
                {app.referred_by ? (
                  <span>{app.referred_by.name}</span>
                ) : (
                  <span className="text-muted-foreground">No referral</span>
                )}
              </TableCell>
              <TableCell>
                {formatDistanceToNow(new Date(app.created_at), { addSuffix: true })}
              </TableCell>
              <TableCell>
                <Badge className={statusColors[app.status] || ''}>
                  {app.status.replace('_', ' ')}
                </Badge>
              </TableCell>
              <TableCell>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {app.status === 'pending' && (
                      <DropdownMenuItem onClick={() => handleSendInvite(app.id)}>
                        <Send className="mr-2 h-4 w-4" />
                        Send Interview Invite
                      </DropdownMenuItem>
                    )}
                    {['invite_sent', 'interview_scheduled', 'interviewed'].includes(app.status) && (
                      <>
                        <DropdownMenuItem onClick={() => handleApprove(app.id)}>
                          <Check className="mr-2 h-4 w-4" />
                          Approve
                        </DropdownMenuItem>
                        <DropdownMenuItem
                          onClick={() => {
                            setSelectedApp(app)
                            setIsRejectOpen(true)
                          }}
                        >
                          <X className="mr-2 h-4 w-4" />
                          Reject
                        </DropdownMenuItem>
                      </>
                    )}
                    <DropdownMenuItem
                      onClick={() => {
                        setSelectedApp(app)
                        setIsNoteOpen(true)
                      }}
                    >
                      <MessageSquare className="mr-2 h-4 w-4" />
                      Add Note
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {/* Add Note Dialog */}
      <Dialog open={isNoteOpen} onOpenChange={setIsNoteOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Interview Note</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Textarea
              placeholder="Add your notes..."
              value={noteText}
              onChange={(e) => setNoteText(e.target.value)}
              rows={4}
            />
            <Button onClick={handleAddNote} disabled={!noteText}>
              Add Note
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Reject Dialog */}
      <Dialog open={isRejectOpen} onOpenChange={setIsRejectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject Application</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <Textarea
              placeholder="Reason for rejection..."
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              rows={4}
            />
            <Button variant="destructive" onClick={handleReject} disabled={!rejectReason}>
              Reject Application
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
```

**Step 5: Create applications page**

Create `src/app/(portal)/admin/applications/page.tsx`:
```typescript
import { getApplications } from './actions'
import { ApplicationTable } from './application-table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: { status?: string }
}) {
  const status = searchParams.status || 'pending'
  const applications = await getApplications(status)

  const statuses = [
    { value: 'pending', label: 'Pending' },
    { value: 'invite_sent', label: 'Invite Sent' },
    { value: 'interview_scheduled', label: 'Scheduled' },
    { value: 'approved', label: 'Approved' },
    { value: 'rejected', label: 'Rejected' },
    { value: 'all', label: 'All' },
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Applications</h1>
        <p className="text-muted-foreground">Review and manage camp applications</p>
      </div>

      <Tabs defaultValue={status}>
        <TabsList>
          {statuses.map((s) => (
            <TabsTrigger key={s.value} value={s.value} asChild>
              <a href={`/admin/applications?status=${s.value}`}>{s.label}</a>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {applications.length > 0 ? (
        <ApplicationTable applications={applications as any} />
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          No applications found
        </div>
      )}
    </div>
  )
}
```

**Step 6: Verify admin applications page works**

```bash
pnpm dev
```

Navigate to http://localhost:3000/admin/applications (need to be logged in as admin)

Expected: Applications table displays with filters

**Step 7: Commit**

```bash
git add -A
git commit -m "feat: add admin application queue

- Admin layout and navigation
- Application table with status filters
- Send interview invite action
- Approve/reject with reasons
- Interview notes (multi-admin)

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 3: Create Cal.com Webhook Handler

**Files:**
- Create: `src/app/api/webhooks/calcom/route.ts`

**Step 1: Create Cal.com webhook handler**

Create `src/app/api/webhooks/calcom/route.ts`:
```typescript
import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import crypto from 'crypto'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

function verifySignature(payload: string, signature: string, secret: string): boolean {
  const expectedSignature = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex')

  return crypto.timingSafeEqual(
    Buffer.from(signature),
    Buffer.from(expectedSignature)
  )
}

export async function POST(request: Request) {
  const payload = await request.text()
  const signature = request.headers.get('x-cal-signature-256') || ''

  // Log the webhook
  await supabase.from('webhook_logs').insert({
    provider: 'calcom',
    event_type: 'unknown',
    payload: JSON.parse(payload),
    processing_status: 'pending',
  })

  // Verify signature if secret is configured
  const secret = process.env.CALCOM_WEBHOOK_SECRET
  if (secret && !verifySignature(payload, signature, secret)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  const event = JSON.parse(payload)

  try {
    switch (event.triggerEvent) {
      case 'BOOKING_CREATED':
        await handleBookingCreated(event.payload)
        break

      case 'BOOKING_CANCELLED':
        await handleBookingCancelled(event.payload)
        break

      case 'BOOKING_RESCHEDULED':
        await handleBookingRescheduled(event.payload)
        break

      default:
        console.log('Unhandled Cal.com event:', event.triggerEvent)
    }

    // Mark as processed
    await supabase
      .from('webhook_logs')
      .update({ processing_status: 'processed', processed_at: new Date().toISOString() })
      .eq('payload->id', event.id)

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error('Cal.com webhook error:', error)

    await supabase
      .from('webhook_logs')
      .update({
        processing_status: 'failed',
        error_message: error instanceof Error ? error.message : 'Unknown error',
      })
      .eq('payload->id', event.id)

    return NextResponse.json({ error: 'Processing failed' }, { status: 500 })
  }
}

async function handleBookingCreated(booking: any) {
  const attendeeEmail = booking.attendees?.[0]?.email

  if (!attendeeEmail) {
    console.error('No attendee email in booking')
    return
  }

  // Find member by email
  const { data: member } = await supabase
    .from('members')
    .select('id')
    .eq('email', attendeeEmail)
    .single()

  if (!member) {
    console.error('Member not found for email:', attendeeEmail)
    return
  }

  // Update application status
  await supabase
    .from('applications')
    .update({
      status: 'interview_scheduled',
      interview_scheduled_at: booking.startTime,
    })
    .eq('member_id', member.id)
    .eq('year', new Date().getFullYear())

  // Update member status
  await supabase
    .from('members')
    .update({ status: 'interview_scheduled' })
    .eq('id', member.id)
}

async function handleBookingCancelled(booking: any) {
  const attendeeEmail = booking.attendees?.[0]?.email

  if (!attendeeEmail) return

  const { data: member } = await supabase
    .from('members')
    .select('id')
    .eq('email', attendeeEmail)
    .single()

  if (!member) return

  // Revert to invite_sent status
  await supabase
    .from('applications')
    .update({
      status: 'invite_sent',
      interview_scheduled_at: null,
    })
    .eq('member_id', member.id)
    .eq('year', new Date().getFullYear())

  await supabase
    .from('members')
    .update({ status: 'invite_sent' })
    .eq('id', member.id)
}

async function handleBookingRescheduled(booking: any) {
  const attendeeEmail = booking.attendees?.[0]?.email

  if (!attendeeEmail) return

  const { data: member } = await supabase
    .from('members')
    .select('id')
    .eq('email', attendeeEmail)
    .single()

  if (!member) return

  await supabase
    .from('applications')
    .update({
      interview_scheduled_at: booking.startTime,
    })
    .eq('member_id', member.id)
    .eq('year', new Date().getFullYear())
}
```

**Step 2: Commit**

```bash
git add src/app/api/webhooks/calcom/
git commit -m "feat: add Cal.com webhook handler

- Handle booking created/cancelled/rescheduled
- Update application and member status
- Signature verification
- Webhook logging

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 4: Create Applicant Status Page

**Files:**
- Create: `src/app/(portal)/apply/status/page.tsx`

**Step 1: Create status page**

Create `src/app/(portal)/apply/status/page.tsx`:
```typescript
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { CheckCircle, Clock, Calendar, CreditCard, XCircle } from 'lucide-react'

const statusSteps = [
  { status: 'pending', label: 'Application Submitted', icon: Clock },
  { status: 'invite_sent', label: 'Interview Invited', icon: Calendar },
  { status: 'interview_scheduled', label: 'Interview Scheduled', icon: Calendar },
  { status: 'approved', label: 'Approved', icon: CheckCircle },
  { status: 'active', label: 'Dues Paid', icon: CreditCard },
]

const statusOrder = ['pending', 'invite_sent', 'interview_scheduled', 'approved', 'active']

export default async function StatusPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: member } = await supabase
    .from('members')
    .select('*')
    .eq('auth_user_id', user.id)
    .single()

  if (!member) {
    redirect('/apply')
  }

  const { data: application } = await supabase
    .from('applications')
    .select('*')
    .eq('member_id', member.id)
    .eq('year', new Date().getFullYear())
    .single()

  if (!application) {
    redirect('/apply')
  }

  const currentStatusIndex = statusOrder.indexOf(member.status)

  // Rejected state
  if (member.status === 'rejected') {
    return (
      <div className="container max-w-2xl py-8">
        <Card>
          <CardHeader className="text-center">
            <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-100">
              <XCircle className="h-6 w-6 text-red-600" />
            </div>
            <CardTitle>Application Not Accepted</CardTitle>
            <CardDescription>
              We appreciate your interest in Waffles & House
            </CardDescription>
          </CardHeader>
          <CardContent className="text-center text-muted-foreground">
            <p>
              Unfortunately, we&apos;re unable to offer you a spot at this time.
            </p>
            {application.rejection_reason && (
              <p className="mt-4 text-sm">
                {application.rejection_reason}
              </p>
            )}
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="container max-w-2xl py-8">
      <div className="mb-8">
        <h1 className="text-3xl font-bold">Application Status</h1>
        <p className="text-muted-foreground">Hi {member.name.split(' ')[0]}, here&apos;s where you stand</p>
      </div>

      <Card className="mb-8">
        <CardContent className="pt-6">
          <div className="space-y-4">
            {statusSteps.map((step, index) => {
              const stepIndex = statusOrder.indexOf(step.status)
              const isComplete = stepIndex <= currentStatusIndex
              const isCurrent = step.status === member.status
              const Icon = step.icon

              return (
                <div
                  key={step.status}
                  className={`flex items-center gap-4 p-3 rounded-lg ${
                    isCurrent ? 'bg-primary/10 border border-primary' : ''
                  }`}
                >
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-full ${
                      isComplete
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="flex-1">
                    <div className="font-medium">{step.label}</div>
                    {isCurrent && (
                      <div className="text-sm text-muted-foreground">
                        {getStatusMessage(member.status, application)}
                      </div>
                    )}
                  </div>
                  {isComplete && <Badge variant="secondary">Done</Badge>}
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Interview scheduling button */}
      {member.status === 'invite_sent' && (
        <Card>
          <CardHeader>
            <CardTitle>Schedule Your Interview</CardTitle>
            <CardDescription>
              Click below to book a time to chat with our team
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <a href="/apply/interview">Schedule Interview</a>
            </Button>
          </CardContent>
        </Card>
      )}

      {/* Payment button */}
      {member.status === 'approved' && (
        <Card>
          <CardHeader>
            <CardTitle>Complete Your Payment</CardTitle>
            <CardDescription>
              You&apos;re approved! Pay your dues to finalize membership.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild>
              <a href="/apply/payment">Pay Dues</a>
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}

function getStatusMessage(status: string, application: any): string {
  switch (status) {
    case 'pending':
      return 'We\'re reviewing your application. You\'ll hear from us soon!'
    case 'invite_sent':
      return 'You\'re invited to interview! Schedule a time below.'
    case 'interview_scheduled':
      const date = application.interview_scheduled_at
        ? new Date(application.interview_scheduled_at).toLocaleDateString()
        : 'soon'
      return `Your interview is scheduled for ${date}`
    case 'approved':
      return 'Congratulations! Pay your dues to complete registration.'
    case 'active':
      return 'You\'re all set! See you on the playa.'
    default:
      return ''
  }
}
```

**Step 2: Commit**

```bash
git add src/app/\(portal\)/apply/
git commit -m "feat: add applicant status page

- Progress stepper showing current status
- Status-specific messaging
- Interview scheduling CTA
- Payment CTA when approved

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Summary

Phase 3 establishes:
- Public application form with referral autofill
- Member search for referrer selection
- Admin application queue with status filters
- Send interview invite action (manual gate)
- Approve/reject with notes
- Cal.com webhook handler
- Applicant status tracking page

**Next:** Phase 4 - Payments & Shelters
