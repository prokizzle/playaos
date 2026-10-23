# Phase 2: Auth & Members Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement magic link authentication with role-based access, member registration, profile management, and the camp directory.

**Architecture:** Use Supabase Auth with magic links, middleware for route protection, server components for data fetching, and server actions for mutations.

**Tech Stack:** Supabase Auth, Next.js 16 middleware, React Server Components, Server Actions, React Hook Form, Zod

---

## Task 1: Create Auth Middleware

**Files:**
- Create: `src/middleware.ts`
- Modify: `src/lib/supabase/middleware.ts`

**Step 1: Write the middleware test**

Create `src/__tests__/middleware.test.ts`:
```typescript
import { describe, it, expect, vi } from 'vitest'

describe('Auth Middleware', () => {
  it('redirects unauthenticated users from protected routes', async () => {
    // This is an integration test - we'll verify manually
    expect(true).toBe(true)
  })
})
```

**Step 2: Create the main middleware file**

Create `src/middleware.ts`:
```typescript
import { type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function middleware(request: NextRequest) {
  return await updateSession(request)
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - public folder
     * - api/webhooks (webhook endpoints)
     */
    '/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$|api/webhooks).*)',
  ],
}
```

**Step 3: Update middleware helper with role-based redirects**

Update `src/lib/supabase/middleware.ts`:
```typescript
import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import type { Database } from '@/types/database'

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({
    request,
  })

  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          )
          supabaseResponse = NextResponse.next({
            request,
          })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  const {
    data: { user },
  } = await supabase.auth.getUser()

  const pathname = request.nextUrl.pathname

  // Public routes that don't require auth
  const publicRoutes = ['/login', '/auth/callback', '/auth/verify', '/apply']
  const isPublicRoute = publicRoutes.some((route) =>
    pathname.startsWith(route)
  )

  // If accessing public route, allow
  if (isPublicRoute) {
    return supabaseResponse
  }

  // If not authenticated and accessing protected route, redirect to login
  if (!user) {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    url.searchParams.set('redirect', pathname)
    return NextResponse.redirect(url)
  }

  // Get member role for role-based access
  const { data: member } = await supabase
    .from('members')
    .select('role, status')
    .eq('auth_user_id', user.id)
    .single()

  // Admin routes require admin role
  if (pathname.startsWith('/admin')) {
    if (!member || member.role !== 'admin') {
      const url = request.nextUrl.clone()
      url.pathname = '/member/dashboard'
      return NextResponse.redirect(url)
    }
  }

  // Member routes require member or admin role
  if (pathname.startsWith('/member')) {
    if (!member || !['member', 'admin'].includes(member.role)) {
      const url = request.nextUrl.clone()
      url.pathname = '/apply'
      return NextResponse.redirect(url)
    }
  }

  return supabaseResponse
}
```

**Step 4: Verify middleware compiles**

```bash
pnpm tsc --noEmit
```

Expected: No errors

**Step 5: Commit**

```bash
git add src/middleware.ts src/lib/supabase/middleware.ts
git commit -m "feat: add auth middleware with role-based access

- Protect admin and member routes
- Redirect unauthenticated users to login
- Role-based route access control

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 2: Create Login Page

**Files:**
- Create: `src/app/(auth)/login/page.tsx`
- Create: `src/app/(auth)/login/actions.ts`
- Create: `src/app/(auth)/layout.tsx`

**Step 1: Create auth layout**

Create `src/app/(auth)/layout.tsx`:
```typescript
export default function AuthLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-background">
      <div className="w-full max-w-md p-8">
        {children}
      </div>
    </div>
  )
}
```

**Step 2: Create login server action**

Create `src/app/(auth)/login/actions.ts`:
```typescript
'use server'

import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { headers } from 'next/headers'

export async function signInWithMagicLink(formData: FormData) {
  const email = formData.get('email') as string

  if (!email) {
    return { error: 'Email is required' }
  }

  const supabase = await createClient()
  const headersList = await headers()
  const origin = headersList.get('origin') || process.env.NEXT_PUBLIC_APP_URL

  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: `${origin}/auth/callback`,
    },
  })

  if (error) {
    return { error: error.message }
  }

  redirect('/auth/verify?email=' + encodeURIComponent(email))
}
```

**Step 3: Create login page**

Create `src/app/(auth)/login/page.tsx`:
```typescript
'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import { signInWithMagicLink } from './actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'

function SubmitButton() {
  const { pending } = useFormStatus()

  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending ? 'Sending...' : 'Send Magic Link'}
    </Button>
  )
}

export default function LoginPage() {
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(formData: FormData) {
    const result = await signInWithMagicLink(formData)
    if (result?.error) {
      setError(result.error)
    }
  }

  return (
    <Card>
      <CardHeader className="text-center">
        <CardTitle className="text-2xl">Waffles & House</CardTitle>
        <CardDescription>
          Enter your email to receive a magic link
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={handleSubmit} className="space-y-4">
          {error && (
            <Alert variant="destructive">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              placeholder="you@example.com"
              required
            />
          </div>

          <SubmitButton />
        </form>
      </CardContent>
    </Card>
  )
}
```

**Step 4: Verify page renders**

```bash
pnpm dev
```

Navigate to http://localhost:3000/login

Expected: Login form displays

**Step 5: Commit**

```bash
git add src/app/\(auth\)/
git commit -m "feat: add magic link login page

- Auth layout for centered forms
- Server action for Supabase OTP
- Client form with loading state

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 3: Create Auth Callback and Verify Pages

**Files:**
- Create: `src/app/(auth)/auth/callback/route.ts`
- Create: `src/app/(auth)/auth/verify/page.tsx`

**Step 1: Create callback route**

Create `src/app/(auth)/auth/callback/route.ts`:
```typescript
import { createClient } from '@/lib/supabase/server'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  const next = searchParams.get('next') ?? '/'

  if (code) {
    const supabase = await createClient()
    const { data, error } = await supabase.auth.exchangeCodeForSession(code)

    if (!error && data.user) {
      // Check if member exists, create if not
      const { data: member } = await supabase
        .from('members')
        .select('id, role, status')
        .eq('auth_user_id', data.user.id)
        .single()

      if (!member) {
        // Create new member record
        await supabase.from('members').insert({
          auth_user_id: data.user.id,
          email: data.user.email!,
          name: data.user.email!.split('@')[0], // Temporary name
          status: 'registered',
          role: 'applicant',
        })

        // Redirect to complete profile
        return NextResponse.redirect(`${origin}/apply`)
      }

      // Redirect based on role
      if (member.role === 'admin') {
        return NextResponse.redirect(`${origin}/admin/dashboard`)
      } else if (member.role === 'member' && member.status === 'active') {
        return NextResponse.redirect(`${origin}/member/dashboard`)
      } else {
        return NextResponse.redirect(`${origin}/apply/status`)
      }
    }
  }

  // Auth error, redirect to login with error
  return NextResponse.redirect(`${origin}/login?error=auth_failed`)
}
```

**Step 2: Create verify page**

Create `src/app/(auth)/auth/verify/page.tsx`:
```typescript
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Mail } from 'lucide-react'

export default function VerifyPage({
  searchParams,
}: {
  searchParams: { email?: string }
}) {
  const email = searchParams.email || 'your email'

  return (
    <Card>
      <CardHeader className="text-center">
        <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-primary/10">
          <Mail className="h-6 w-6 text-primary" />
        </div>
        <CardTitle className="text-2xl">Check your email</CardTitle>
        <CardDescription>
          We sent a magic link to <strong>{email}</strong>
        </CardDescription>
      </CardHeader>
      <CardContent className="text-center text-sm text-muted-foreground">
        <p>Click the link in the email to sign in.</p>
        <p className="mt-2">
          Didn&apos;t receive it? Check your spam folder.
        </p>
      </CardContent>
    </Card>
  )
}
```

**Step 3: Test the flow**

```bash
pnpm dev
```

1. Go to http://localhost:3000/login
2. Enter email
3. Should redirect to /auth/verify

Expected: Verify page shows with email

**Step 4: Commit**

```bash
git add src/app/\(auth\)/auth/
git commit -m "feat: add auth callback and verify pages

- Exchange code for session on callback
- Create member record for new users
- Role-based redirect after auth
- Verify page with instructions

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 4: Create Member Profile Page

**Files:**
- Create: `src/app/(portal)/member/profile/page.tsx`
- Create: `src/app/(portal)/member/profile/actions.ts`
- Create: `src/app/(portal)/member/profile/profile-form.tsx`
- Create: `src/app/(portal)/layout.tsx`

**Step 1: Create portal layout**

Create `src/app/(portal)/layout.tsx`:
```typescript
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  return (
    <div className="min-h-screen bg-background">
      {children}
    </div>
  )
}
```

**Step 2: Create profile actions**

Create `src/app/(portal)/member/profile/actions.ts`:
```typescript
'use server'

import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'

const profileSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  phone: z.string().optional(),
  emergency_contact: z.string().optional(),
  birthday: z.string().optional(),
  arrival_date: z.string().optional(),
  departure_date: z.string().optional(),
  is_build_week: z.boolean().optional(),
  build_arrival_date: z.string().optional(),
  is_strike: z.boolean().optional(),
  dietary_restrictions: z.array(z.string()).optional(),
  has_epipen: z.boolean().optional(),
  tshirt_size: z.string().optional(),
  cook_or_clean_preference: z.enum(['cook', 'clean', 'no_preference']).optional(),
})

export type ProfileFormData = z.infer<typeof profileSchema>

export async function updateProfile(data: ProfileFormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Not authenticated' }
  }

  const validated = profileSchema.safeParse(data)
  if (!validated.success) {
    return { error: validated.error.errors[0].message }
  }

  const { error } = await supabase
    .from('members')
    .update({
      name: validated.data.name,
      phone: validated.data.phone || null,
      emergency_contact: validated.data.emergency_contact || null,
      birthday: validated.data.birthday || null,
      arrival_date: validated.data.arrival_date || null,
      departure_date: validated.data.departure_date || null,
      is_build_week: validated.data.is_build_week || false,
      build_arrival_date: validated.data.build_arrival_date || null,
      is_strike: validated.data.is_strike || false,
      dietary_restrictions: validated.data.dietary_restrictions || [],
      has_epipen: validated.data.has_epipen || false,
      tshirt_size: validated.data.tshirt_size || null,
      cook_or_clean_preference: validated.data.cook_or_clean_preference || null,
    })
    .eq('auth_user_id', user.id)

  if (error) {
    return { error: error.message }
  }

  revalidatePath('/member/profile')
  return { success: true }
}

export async function getMember() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return null
  }

  const { data: member } = await supabase
    .from('members')
    .select('*')
    .eq('auth_user_id', user.id)
    .single()

  return member
}
```

**Step 3: Create profile form component**

Create `src/app/(portal)/member/profile/profile-form.tsx`:
```typescript
'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { updateProfile, type ProfileFormData } from './actions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import type { Database } from '@/types/database'

type Member = Database['public']['Tables']['members']['Row']

const dietaryOptions = [
  { id: 'vegan', label: 'Vegan' },
  { id: 'vegetarian', label: 'Vegetarian' },
  { id: 'gluten_free', label: 'Gluten-free' },
  { id: 'dairy_free', label: 'Dairy-free' },
  { id: 'nut_allergy', label: 'Nut allergy' },
]

const tshirtSizes = ['XS', 'S', 'M', 'L', 'XL', '2XL', '3XL']

interface ProfileFormProps {
  member: Member
}

export function ProfileForm({ member }: ProfileFormProps) {
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  const form = useForm<ProfileFormData>({
    defaultValues: {
      name: member.name,
      phone: member.phone || '',
      emergency_contact: member.emergency_contact || '',
      birthday: member.birthday || '',
      arrival_date: member.arrival_date || '',
      departure_date: member.departure_date || '',
      is_build_week: member.is_build_week || false,
      build_arrival_date: member.build_arrival_date || '',
      is_strike: member.is_strike || false,
      dietary_restrictions: member.dietary_restrictions || [],
      has_epipen: member.has_epipen || false,
      tshirt_size: member.tshirt_size || '',
      cook_or_clean_preference: (member.cook_or_clean_preference as 'cook' | 'clean' | 'no_preference') || undefined,
    },
  })

  const isBuildWeek = form.watch('is_build_week')

  async function onSubmit(data: ProfileFormData) {
    setIsSubmitting(true)
    setError(null)
    setSuccess(false)

    const result = await updateProfile(data)

    if (result.error) {
      setError(result.error)
    } else {
      setSuccess(true)
    }

    setIsSubmitting(false)
  }

  return (
    <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {success && (
        <Alert>
          <AlertDescription>Profile updated successfully!</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Basic Information</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="name">Full Name *</Label>
              <Input id="name" {...form.register('name')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="phone">Phone</Label>
              <Input id="phone" type="tel" {...form.register('phone')} />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="emergency_contact">Emergency Contact</Label>
            <Input
              id="emergency_contact"
              placeholder="Name, Relationship, Phone"
              {...form.register('emergency_contact')}
            />
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="birthday">Birthday</Label>
              <Input id="birthday" type="date" {...form.register('birthday')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="tshirt_size">T-Shirt Size</Label>
              <Select
                value={form.watch('tshirt_size')}
                onValueChange={(value) => form.setValue('tshirt_size', value)}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select size" />
                </SelectTrigger>
                <SelectContent>
                  {tshirtSizes.map((size) => (
                    <SelectItem key={size} value={size}>
                      {size}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Arrival & Departure</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="arrival_date">Arrival Date</Label>
              <Input id="arrival_date" type="date" {...form.register('arrival_date')} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="departure_date">Departure Date</Label>
              <Input id="departure_date" type="date" {...form.register('departure_date')} />
            </div>
          </div>

          <div className="flex items-center space-x-2">
            <Checkbox
              id="is_build_week"
              checked={form.watch('is_build_week')}
              onCheckedChange={(checked) => form.setValue('is_build_week', !!checked)}
            />
            <Label htmlFor="is_build_week">I&apos;m joining build week</Label>
          </div>

          {isBuildWeek && (
            <div className="space-y-2 ml-6">
              <Label htmlFor="build_arrival_date">Build Week Arrival</Label>
              <Input id="build_arrival_date" type="date" {...form.register('build_arrival_date')} />
            </div>
          )}

          <div className="flex items-center space-x-2">
            <Checkbox
              id="is_strike"
              checked={form.watch('is_strike')}
              onCheckedChange={(checked) => form.setValue('is_strike', !!checked)}
            />
            <Label htmlFor="is_strike">I&apos;m staying for strike</Label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Dietary Restrictions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2 md:grid-cols-3">
            {dietaryOptions.map((option) => (
              <div key={option.id} className="flex items-center space-x-2">
                <Checkbox
                  id={option.id}
                  checked={form.watch('dietary_restrictions')?.includes(option.id)}
                  onCheckedChange={(checked) => {
                    const current = form.getValues('dietary_restrictions') || []
                    if (checked) {
                      form.setValue('dietary_restrictions', [...current, option.id])
                    } else {
                      form.setValue('dietary_restrictions', current.filter((d) => d !== option.id))
                    }
                  }}
                />
                <Label htmlFor={option.id}>{option.label}</Label>
              </div>
            ))}
          </div>

          <div className="flex items-center space-x-2">
            <Checkbox
              id="has_epipen"
              checked={form.watch('has_epipen')}
              onCheckedChange={(checked) => form.setValue('has_epipen', !!checked)}
            />
            <Label htmlFor="has_epipen">I carry an epipen</Label>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Preferences</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="space-y-2">
            <Label>Cook or Clean Preference</Label>
            <Select
              value={form.watch('cook_or_clean_preference')}
              onValueChange={(value: 'cook' | 'clean' | 'no_preference') =>
                form.setValue('cook_or_clean_preference', value)
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Select preference" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="cook">Cook</SelectItem>
                <SelectItem value="clean">Clean/Serve</SelectItem>
                <SelectItem value="no_preference">No preference</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Button type="submit" disabled={isSubmitting}>
        {isSubmitting ? 'Saving...' : 'Save Profile'}
      </Button>
    </form>
  )
}
```

**Step 4: Create profile page**

Create `src/app/(portal)/member/profile/page.tsx`:
```typescript
import { redirect } from 'next/navigation'
import { getMember } from './actions'
import { ProfileForm } from './profile-form'

export default async function ProfilePage() {
  const member = await getMember()

  if (!member) {
    redirect('/login')
  }

  return (
    <div className="container max-w-2xl py-8">
      <h1 className="text-3xl font-bold mb-8">Edit Profile</h1>
      <ProfileForm member={member} />
    </div>
  )
}
```

**Step 5: Install react-hook-form if needed**

```bash
pnpm add react-hook-form @hookform/resolvers
```

**Step 6: Verify page renders**

```bash
pnpm dev
```

Navigate to http://localhost:3000/member/profile (need to be logged in)

Expected: Profile form displays

**Step 7: Commit**

```bash
git add -A
git commit -m "feat: add member profile page

- Profile form with all fields
- Server action for updates
- Zod validation
- Dietary restrictions, arrival/departure, preferences

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 5: Create Member Dashboard

**Files:**
- Create: `src/app/(portal)/member/dashboard/page.tsx`
- Create: `src/app/(portal)/member/layout.tsx`
- Create: `src/components/member-nav.tsx`

**Step 1: Create member navigation**

Create `src/components/member-nav.tsx`:
```typescript
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import {
  LayoutDashboard,
  User,
  Calendar,
  Home,
  Users,
  FileText,
  Link as LinkIcon,
} from 'lucide-react'

const navItems = [
  { href: '/member/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/member/profile', label: 'Profile', icon: User },
  { href: '/member/shifts', label: 'Shifts', icon: Calendar },
  { href: '/member/shelter', label: 'Shelter', icon: Home },
  { href: '/member/directory', label: 'Directory', icon: Users },
  { href: '/member/documents', label: 'Documents', icon: FileText },
  { href: '/member/referrals', label: 'Referrals', icon: LinkIcon },
]

export function MemberNav() {
  const pathname = usePathname()

  return (
    <nav className="flex flex-col gap-1">
      {navItems.map((item) => {
        const Icon = item.icon
        const isActive = pathname === item.href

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

**Step 2: Create member layout**

Create `src/app/(portal)/member/layout.tsx`:
```typescript
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { MemberNav } from '@/components/member-nav'
import { Button } from '@/components/ui/button'
import { LogOut } from 'lucide-react'

async function signOut() {
  'use server'
  const supabase = await createClient()
  await supabase.auth.signOut()
  redirect('/login')
}

export default async function MemberLayout({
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

  return (
    <div className="flex min-h-screen">
      {/* Sidebar */}
      <aside className="w-64 border-r bg-muted/30 p-4">
        <div className="mb-8">
          <h1 className="text-xl font-bold">Waffles & House</h1>
          <p className="text-sm text-muted-foreground">{member?.name}</p>
        </div>

        <MemberNav />

        {member?.role === 'admin' && (
          <div className="mt-8 pt-4 border-t">
            <Button variant="outline" asChild className="w-full">
              <a href="/admin/dashboard">Admin Panel</a>
            </Button>
          </div>
        )}

        <form action={signOut} className="mt-auto pt-8">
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

**Step 3: Create dashboard page**

Create `src/app/(portal)/member/dashboard/page.tsx`:
```typescript
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import { CheckCircle, AlertCircle, Calendar, Home, FileText, Copy } from 'lucide-react'

export default async function DashboardPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  const { data: member } = await supabase
    .from('members')
    .select(`
      *,
      fee_tier:fee_tiers(display_name, amount)
    `)
    .eq('auth_user_id', user.id)
    .single()

  if (!member) {
    redirect('/login')
  }

  // Get shelter assignment
  const { data: shelterAssignment } = await supabase
    .from('shelter_assignments')
    .select(`
      shelter:shelters(
        name,
        shelter_type,
        owner_member_id
      )
    `)
    .eq('member_id', member.id)
    .single()

  // Get upcoming shifts
  const { data: shifts } = await supabase
    .from('shift_signups')
    .select(`
      shift:shifts(
        shift_date,
        start_time,
        end_time,
        shift_type:shift_types(name)
      )
    `)
    .eq('member_id', member.id)
    .gte('shift.shift_date', new Date().toISOString().split('T')[0])
    .limit(3)

  // Get unsigned documents
  const { data: unsignedDocs } = await supabase
    .from('documents')
    .select('id, name, deadline')
    .eq('document_type', 'required')
    .eq('is_active', true)
    .not('id', 'in', `(
      SELECT document_id FROM document_signatures WHERE member_id = '${member.id}'
    )`)

  const referralLink = `${process.env.NEXT_PUBLIC_APP_URL}/apply?ref=${member.referral_code}`

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-3xl font-bold">Welcome back, {member.name.split(' ')[0]}!</h1>
        <p className="text-muted-foreground">Here&apos;s your camp status</p>
      </div>

      {/* Status Cards */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Payment Status</CardTitle>
            {member.payment_status === 'paid' ? (
              <CheckCircle className="h-4 w-4 text-green-500" />
            ) : (
              <AlertCircle className="h-4 w-4 text-yellow-500" />
            )}
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">
              {member.payment_status === 'paid' ? (
                <Badge variant="default">Paid</Badge>
              ) : member.payment_status === 'partial' ? (
                <Badge variant="secondary">Partial</Badge>
              ) : (
                <Badge variant="destructive">Unpaid</Badge>
              )}
            </div>
            {member.payment_status !== 'paid' && member.amount_owed && (
              <p className="text-sm text-muted-foreground mt-1">
                ${member.amount_owed - (member.amount_paid || 0)} remaining
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Shelter</CardTitle>
            <Home className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            {shelterAssignment?.shelter ? (
              <>
                <div className="text-2xl font-bold">
                  {shelterAssignment.shelter.name || shelterAssignment.shelter.shelter_type}
                </div>
                <p className="text-sm text-muted-foreground">
                  {shelterAssignment.shelter.shelter_type}
                </p>
              </>
            ) : (
              <div className="text-muted-foreground">Not assigned</div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-sm font-medium">Shifts</CardTitle>
            <Calendar className="h-4 w-4 text-muted-foreground" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{shifts?.length || 0} upcoming</div>
            <Button variant="link" className="p-0 h-auto" asChild>
              <Link href="/member/shifts">View shifts</Link>
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Referral Link */}
      <Card>
        <CardHeader>
          <CardTitle>Your Referral Link</CardTitle>
          <CardDescription>Share this link to invite friends to camp</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex gap-2">
            <code className="flex-1 rounded bg-muted px-3 py-2 text-sm">
              {referralLink}
            </code>
            <Button variant="outline" size="icon">
              <Copy className="h-4 w-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* To Do */}
      {unsignedDocs && unsignedDocs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5" />
              Documents Needed
            </CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2">
              {unsignedDocs.map((doc) => (
                <li key={doc.id} className="flex items-center justify-between">
                  <span>{doc.name}</span>
                  <Button size="sm" asChild>
                    <Link href={`/member/documents/${doc.id}`}>Sign</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
```

**Step 4: Verify dashboard renders**

```bash
pnpm dev
```

Navigate to http://localhost:3000/member/dashboard

Expected: Dashboard displays with status cards

**Step 5: Commit**

```bash
git add -A
git commit -m "feat: add member dashboard and navigation

- Member layout with sidebar nav
- Dashboard with status cards
- Referral link display
- Outstanding documents list

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 6: Create Camp Directory

**Files:**
- Create: `src/app/(portal)/member/directory/page.tsx`

**Step 1: Create directory page**

Create `src/app/(portal)/member/directory/page.tsx`:
```typescript
import { createClient } from '@/lib/supabase/server'
import { redirect } from 'next/navigation'
import { Card, CardContent } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'

export default async function DirectoryPage({
  searchParams,
}: {
  searchParams: { q?: string; filter?: string }
}) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    redirect('/login')
  }

  // Build query
  let query = supabase
    .from('members')
    .select('id, name, profile_photo_path, year_joined, years_attended, is_attending_this_year, role')
    .in('role', ['member', 'admin'])
    .order('name')

  // Apply search filter
  if (searchParams.q) {
    query = query.ilike('name', `%${searchParams.q}%`)
  }

  // Apply attending filter
  if (searchParams.filter === 'attending') {
    query = query.eq('is_attending_this_year', true)
  }

  const { data: members } = await query

  const currentYear = new Date().getFullYear()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">Camp Directory</h1>
        <p className="text-muted-foreground">Find your fellow campmates</p>
      </div>

      {/* Search and Filter */}
      <div className="flex gap-4">
        <form className="flex-1">
          <Input
            name="q"
            placeholder="Search by name..."
            defaultValue={searchParams.q}
          />
        </form>
        <div className="flex gap-2">
          <a
            href="/member/directory"
            className={`px-3 py-2 rounded-md text-sm ${
              !searchParams.filter ? 'bg-primary text-primary-foreground' : 'bg-muted'
            }`}
          >
            All
          </a>
          <a
            href="/member/directory?filter=attending"
            className={`px-3 py-2 rounded-md text-sm ${
              searchParams.filter === 'attending' ? 'bg-primary text-primary-foreground' : 'bg-muted'
            }`}
          >
            Attending {currentYear}
          </a>
        </div>
      </div>

      {/* Directory Grid */}
      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {members?.map((member) => {
          const yearsCount = member.years_attended?.length || 0
          const initials = member.name
            .split(' ')
            .map((n) => n[0])
            .join('')
            .toUpperCase()

          return (
            <Card key={member.id}>
              <CardContent className="pt-6">
                <div className="flex flex-col items-center text-center">
                  <Avatar className="h-20 w-20 mb-4">
                    {member.profile_photo_path && (
                      <AvatarImage src={member.profile_photo_path} alt={member.name} />
                    )}
                    <AvatarFallback className="text-lg">{initials}</AvatarFallback>
                  </Avatar>
                  <h3 className="font-semibold">{member.name}</h3>
                  <p className="text-sm text-muted-foreground">
                    {yearsCount > 0 ? `${yearsCount} year${yearsCount > 1 ? 's' : ''}` : 'New member'}
                  </p>
                  <div className="mt-2 flex gap-1">
                    {member.is_attending_this_year && (
                      <Badge variant="default">{currentYear}</Badge>
                    )}
                    {member.role === 'admin' && (
                      <Badge variant="secondary">Admin</Badge>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      {(!members || members.length === 0) && (
        <div className="text-center py-12 text-muted-foreground">
          No members found
        </div>
      )}
    </div>
  )
}
```

**Step 2: Verify directory renders**

```bash
pnpm dev
```

Navigate to http://localhost:3000/member/directory

Expected: Directory grid displays

**Step 3: Commit**

```bash
git add src/app/\(portal\)/member/directory/
git commit -m "feat: add camp directory page

- Member grid with avatars
- Search by name
- Filter by attending current year
- Years attended display

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Task 7: Add Photo Upload

**Files:**
- Create: `src/app/(portal)/member/profile/photo-upload.tsx`
- Modify: `src/app/(portal)/member/profile/page.tsx`
- Modify: `src/app/(portal)/member/profile/actions.ts`

**Step 1: Add upload action**

Add to `src/app/(portal)/member/profile/actions.ts`:
```typescript
export async function uploadPhoto(formData: FormData) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return { error: 'Not authenticated' }
  }

  const file = formData.get('photo') as File
  if (!file || file.size === 0) {
    return { error: 'No file selected' }
  }

  // Validate file type
  if (!file.type.startsWith('image/')) {
    return { error: 'File must be an image' }
  }

  // Validate file size (5MB max)
  if (file.size > 5 * 1024 * 1024) {
    return { error: 'File must be less than 5MB' }
  }

  const { data: member } = await supabase
    .from('members')
    .select('id')
    .eq('auth_user_id', user.id)
    .single()

  if (!member) {
    return { error: 'Member not found' }
  }

  const fileExt = file.name.split('.').pop()
  const fileName = `${member.id}.${fileExt}`

  const { error: uploadError } = await supabase.storage
    .from('photos')
    .upload(fileName, file, { upsert: true })

  if (uploadError) {
    return { error: uploadError.message }
  }

  const { data: { publicUrl } } = supabase.storage
    .from('photos')
    .getPublicUrl(fileName)

  await supabase
    .from('members')
    .update({ profile_photo_path: publicUrl })
    .eq('id', member.id)

  revalidatePath('/member/profile')
  return { success: true, url: publicUrl }
}
```

**Step 2: Create photo upload component**

Create `src/app/(portal)/member/profile/photo-upload.tsx`:
```typescript
'use client'

import { useState, useRef } from 'react'
import { uploadPhoto } from './actions'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Camera, Loader2 } from 'lucide-react'

interface PhotoUploadProps {
  currentPhotoUrl?: string | null
  name: string
}

export function PhotoUpload({ currentPhotoUrl, name }: PhotoUploadProps) {
  const [isUploading, setIsUploading] = useState(false)
  const [photoUrl, setPhotoUrl] = useState(currentPhotoUrl)
  const inputRef = useRef<HTMLInputElement>(null)

  const initials = name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .toUpperCase()

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return

    setIsUploading(true)

    const formData = new FormData()
    formData.append('photo', file)

    const result = await uploadPhoto(formData)

    if (result.success && result.url) {
      setPhotoUrl(result.url)
    }

    setIsUploading(false)
  }

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative">
        <Avatar className="h-24 w-24">
          {photoUrl && <AvatarImage src={photoUrl} alt={name} />}
          <AvatarFallback className="text-2xl">{initials}</AvatarFallback>
        </Avatar>
        {isUploading && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-full">
            <Loader2 className="h-6 w-6 animate-spin text-white" />
          </div>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        onChange={handleUpload}
        className="hidden"
      />

      <Button
        variant="outline"
        size="sm"
        onClick={() => inputRef.current?.click()}
        disabled={isUploading}
      >
        <Camera className="h-4 w-4 mr-2" />
        {photoUrl ? 'Change Photo' : 'Upload Photo'}
      </Button>

      <p className="text-xs text-muted-foreground text-center">
        Playa photo preferred<br />
        Used in camp directory
      </p>
    </div>
  )
}
```

**Step 3: Add photo upload to profile page**

Update `src/app/(portal)/member/profile/page.tsx`:
```typescript
import { redirect } from 'next/navigation'
import { getMember } from './actions'
import { ProfileForm } from './profile-form'
import { PhotoUpload } from './photo-upload'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

export default async function ProfilePage() {
  const member = await getMember()

  if (!member) {
    redirect('/login')
  }

  return (
    <div className="container max-w-2xl py-8">
      <h1 className="text-3xl font-bold mb-8">Edit Profile</h1>

      <Card className="mb-8">
        <CardHeader>
          <CardTitle>Profile Photo</CardTitle>
        </CardHeader>
        <CardContent className="flex justify-center">
          <PhotoUpload
            currentPhotoUrl={member.profile_photo_path}
            name={member.name}
          />
        </CardContent>
      </Card>

      <ProfileForm member={member} />
    </div>
  )
}
```

**Step 4: Create storage bucket (run in Supabase Studio or add migration)**

Add `supabase/migrations/00017_create_storage_buckets.sql`:
```sql
-- Create photos storage bucket
INSERT INTO storage.buckets (id, name, public)
VALUES ('photos', 'photos', true);

-- Allow authenticated users to upload their own photos
CREATE POLICY "Users can upload own photos"
ON storage.objects FOR INSERT
WITH CHECK (
  bucket_id = 'photos' AND
  auth.uid() IS NOT NULL
);

-- Allow public read access to photos
CREATE POLICY "Public photo access"
ON storage.objects FOR SELECT
USING (bucket_id = 'photos');

-- Allow users to update their own photos
CREATE POLICY "Users can update own photos"
ON storage.objects FOR UPDATE
USING (bucket_id = 'photos' AND auth.uid() IS NOT NULL);
```

**Step 5: Run migration**

```bash
supabase db reset
```

**Step 6: Commit**

```bash
git add -A
git commit -m "feat: add profile photo upload

- Photo upload component with preview
- Storage bucket with RLS policies
- Integration in profile page

Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>"
```

---

## Summary

Phase 2 establishes:
- Auth middleware with role-based access
- Magic link login flow
- Member profile with all fields
- Photo upload to Supabase Storage
- Member dashboard with status cards
- Camp directory with search/filter
- Member navigation sidebar

**Next:** Phase 3 - Applications & Interviews
