# Phase 6: Email & Polish Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Implement email broadcasts, automated alerts, document reminders, and final polish including navigation, dashboard widgets, and error handling.

**Architecture:** Resend handles transactional emails with tracking. Scheduled jobs (Vercel Cron or Supabase Edge Functions) trigger reminders. All emails are logged for audit and open/click tracking.

**Tech Stack:** Next.js 16, Supabase, Resend, react-email templates, Vercel Cron

---

## Task 1: Email Configuration & Templates

**Files:**
- Create: `src/lib/email/client.ts`
- Create: `src/lib/email/templates/base-template.tsx`
- Create: `src/lib/email/templates/payment-reminder.tsx`
- Create: `src/lib/email/templates/shift-reminder.tsx`
- Create: `src/lib/email/templates/document-reminder.tsx`
- Create: `src/lib/email/templates/application-status.tsx`
- Create: `src/lib/email/templates/broadcast.tsx`

**Step 1: Install dependencies**

```bash
pnpm add resend @react-email/components
```

**Step 2: Create email client**

```typescript
// src/lib/email/client.ts
import { Resend } from 'resend';
import { createClient } from '@/lib/supabase/server';

const resend = new Resend(process.env.RESEND_API_KEY);

const FROM_EMAIL = process.env.EMAIL_FROM || 'noreply@wafflecamp.com';
const FROM_NAME = process.env.EMAIL_FROM_NAME || 'Waffles & House';

interface SendEmailOptions {
  to: string;
  subject: string;
  react: React.ReactElement;
  memberId?: string;
  emailType: string;
  broadcastId?: string;
}

export async function sendEmail({
  to,
  subject,
  react,
  memberId,
  emailType,
  broadcastId,
}: SendEmailOptions) {
  const supabase = await createClient();

  try {
    const { data, error } = await resend.emails.send({
      from: `${FROM_NAME} <${FROM_EMAIL}>`,
      to,
      subject,
      react,
    });

    if (error) throw error;

    // Log the email
    await supabase.from('email_logs').insert({
      member_id: memberId,
      email_type: emailType,
      broadcast_id: broadcastId,
      subject,
      resend_id: data?.id,
    });

    return { success: true, id: data?.id };
  } catch (error) {
    console.error('Email send error:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

export async function sendBulkEmails(
  emails: Array<{
    to: string;
    subject: string;
    react: React.ReactElement;
    memberId: string;
  }>,
  emailType: string,
  broadcastId?: string
) {
  const results = await Promise.allSettled(
    emails.map((email) =>
      sendEmail({
        ...email,
        emailType,
        broadcastId,
      })
    )
  );

  const succeeded = results.filter(
    (r) => r.status === 'fulfilled' && r.value.success
  ).length;

  const failed = results.filter(
    (r) => r.status === 'rejected' || (r.status === 'fulfilled' && !r.value.success)
  ).length;

  return { succeeded, failed, total: emails.length };
}
```

**Step 3: Create base email template**

```typescript
// src/lib/email/templates/base-template.tsx
import {
  Body,
  Container,
  Head,
  Html,
  Img,
  Link,
  Preview,
  Section,
  Text,
} from '@react-email/components';

interface BaseTemplateProps {
  preview: string;
  children: React.ReactNode;
}

export function BaseTemplate({ preview, children }: BaseTemplateProps) {
  return (
    <Html>
      <Head />
      <Preview>{preview}</Preview>
      <Body style={main}>
        <Container style={container}>
          <Section style={header}>
            <Text style={logoText}>🧇 Waffles & House</Text>
          </Section>

          <Section style={content}>
            {children}
          </Section>

          <Section style={footer}>
            <Text style={footerText}>
              Waffles & House Theme Camp • Burning Man
            </Text>
            <Link href="https://wafflecamp.com" style={footerLink}>
              wafflecamp.com
            </Link>
          </Section>
        </Container>
      </Body>
    </Html>
  );
}

const main = {
  backgroundColor: '#f6f9fc',
  fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
};

const container = {
  backgroundColor: '#ffffff',
  margin: '0 auto',
  padding: '20px 0 48px',
  marginBottom: '64px',
  maxWidth: '600px',
};

const header = {
  padding: '24px',
  borderBottom: '1px solid #e6ebf1',
};

const logoText = {
  fontSize: '24px',
  fontWeight: 'bold',
  color: '#1a1a1a',
  margin: 0,
};

const content = {
  padding: '24px',
};

const footer = {
  padding: '24px',
  borderTop: '1px solid #e6ebf1',
  textAlign: 'center' as const,
};

const footerText = {
  color: '#8898aa',
  fontSize: '12px',
  margin: '0 0 8px',
};

const footerLink = {
  color: '#8898aa',
  fontSize: '12px',
  textDecoration: 'underline',
};

export const styles = {
  heading: {
    fontSize: '24px',
    fontWeight: 'bold',
    color: '#1a1a1a',
    margin: '0 0 16px',
  },
  paragraph: {
    fontSize: '16px',
    lineHeight: '24px',
    color: '#525f7f',
    margin: '0 0 16px',
  },
  button: {
    backgroundColor: '#5469d4',
    borderRadius: '5px',
    color: '#fff',
    fontSize: '16px',
    fontWeight: 'bold',
    textDecoration: 'none',
    textAlign: 'center' as const,
    display: 'block',
    padding: '12px 24px',
    margin: '24px 0',
  },
  highlight: {
    backgroundColor: '#f4f4f5',
    padding: '16px',
    borderRadius: '8px',
    margin: '16px 0',
  },
};
```

**Step 4: Create payment reminder template**

```typescript
// src/lib/email/templates/payment-reminder.tsx
import { Text, Link, Section } from '@react-email/components';
import { BaseTemplate, styles } from './base-template';

interface PaymentReminderProps {
  firstName: string;
  amountOwed: number;
  dueDate: string;
  paymentUrl: string;
}

export function PaymentReminderEmail({
  firstName,
  amountOwed,
  dueDate,
  paymentUrl,
}: PaymentReminderProps) {
  return (
    <BaseTemplate preview={`Payment reminder: $${amountOwed.toFixed(2)} due ${dueDate}`}>
      <Text style={styles.heading}>Payment Reminder</Text>

      <Text style={styles.paragraph}>
        Hi {firstName},
      </Text>

      <Text style={styles.paragraph}>
        This is a friendly reminder that your Waffles & House dues are due.
      </Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: 'bold' }}>
          Amount Due: ${amountOwed.toFixed(2)}
        </Text>
        <Text style={{ ...styles.paragraph, margin: '8px 0 0' }}>
          Due Date: {dueDate}
        </Text>
      </Section>

      <Link href={paymentUrl} style={styles.button}>
        Pay Now
      </Link>

      <Text style={styles.paragraph}>
        If you've already made a payment, please disregard this email. Payments
        can take a few days to process.
      </Text>

      <Text style={styles.paragraph}>
        Questions? Reply to this email and we'll help you out.
      </Text>

      <Text style={styles.paragraph}>
        See you on the playa! 🌵
      </Text>
    </BaseTemplate>
  );
}
```

**Step 5: Create shift reminder template**

```typescript
// src/lib/email/templates/shift-reminder.tsx
import { Text, Section } from '@react-email/components';
import { BaseTemplate, styles } from './base-template';

interface ShiftReminderProps {
  firstName: string;
  shiftType: string;
  shiftDate: string;
  startTime: string;
  endTime: string;
  location?: string;
}

export function ShiftReminderEmail({
  firstName,
  shiftType,
  shiftDate,
  startTime,
  endTime,
  location,
}: ShiftReminderProps) {
  return (
    <BaseTemplate preview={`Shift reminder: ${shiftType} tomorrow at ${startTime}`}>
      <Text style={styles.heading}>Shift Reminder</Text>

      <Text style={styles.paragraph}>
        Hi {firstName},
      </Text>

      <Text style={styles.paragraph}>
        Just a reminder that you have a shift tomorrow!
      </Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: 'bold' }}>
          {shiftType}
        </Text>
        <Text style={{ ...styles.paragraph, margin: '8px 0 0' }}>
          📅 {shiftDate}
        </Text>
        <Text style={{ ...styles.paragraph, margin: '4px 0 0' }}>
          ⏰ {startTime} - {endTime}
        </Text>
        {location && (
          <Text style={{ ...styles.paragraph, margin: '4px 0 0' }}>
            📍 {location}
          </Text>
        )}
      </Section>

      <Text style={styles.paragraph}>
        Please arrive a few minutes early. If you can't make it, let us know
        ASAP so we can find a replacement.
      </Text>

      <Text style={styles.paragraph}>
        Thank you for contributing to the camp! 🧇
      </Text>
    </BaseTemplate>
  );
}
```

**Step 6: Create document reminder template**

```typescript
// src/lib/email/templates/document-reminder.tsx
import { Text, Link, Section } from '@react-email/components';
import { BaseTemplate, styles } from './base-template';

interface DocumentReminderProps {
  firstName: string;
  documentName: string;
  deadline: string;
  signUrl: string;
  reminderType: 'initial' | '7day' | '3day' | '1day' | 'overdue';
}

export function DocumentReminderEmail({
  firstName,
  documentName,
  deadline,
  signUrl,
  reminderType,
}: DocumentReminderProps) {
  const urgencyText = {
    initial: 'Please sign this document at your earliest convenience.',
    '7day': 'You have 7 days remaining to sign this document.',
    '3day': 'Only 3 days left to sign this document.',
    '1day': 'This document is due tomorrow!',
    overdue: 'This document is now overdue. Please sign immediately.',
  };

  return (
    <BaseTemplate preview={`Document signature required: ${documentName}`}>
      <Text style={styles.heading}>Document Signature Required</Text>

      <Text style={styles.paragraph}>
        Hi {firstName},
      </Text>

      <Text style={styles.paragraph}>
        {urgencyText[reminderType]}
      </Text>

      <Section style={styles.highlight}>
        <Text style={{ ...styles.paragraph, margin: 0, fontWeight: 'bold' }}>
          📄 {documentName}
        </Text>
        <Text style={{ ...styles.paragraph, margin: '8px 0 0' }}>
          Due: {deadline}
        </Text>
      </Section>

      <Link href={signUrl} style={styles.button}>
        Sign Document
      </Link>

      <Text style={styles.paragraph}>
        This document is required for your participation in camp. If you have
        any questions about the contents, please reach out.
      </Text>
    </BaseTemplate>
  );
}
```

**Step 7: Create application status template**

```typescript
// src/lib/email/templates/application-status.tsx
import { Text, Link, Section } from '@react-email/components';
import { BaseTemplate, styles } from './base-template';

interface ApplicationStatusProps {
  firstName: string;
  status: 'invite_sent' | 'approved' | 'rejected';
  interviewLink?: string;
  paymentLink?: string;
  rejectionReason?: string;
}

export function ApplicationStatusEmail({
  firstName,
  status,
  interviewLink,
  paymentLink,
  rejectionReason,
}: ApplicationStatusProps) {
  return (
    <BaseTemplate preview={`Your Waffles & House application update`}>
      <Text style={styles.heading}>Application Update</Text>

      <Text style={styles.paragraph}>
        Hi {firstName},
      </Text>

      {status === 'invite_sent' && (
        <>
          <Text style={styles.paragraph}>
            Great news! Your application to Waffles & House has been reviewed and
            we'd like to invite you for an interview.
          </Text>

          <Text style={styles.paragraph}>
            Please use the link below to schedule a time that works for you.
            Interviews are casual 15-20 minute video calls where we get to know
            each other.
          </Text>

          {interviewLink && (
            <Link href={interviewLink} style={styles.button}>
              Schedule Interview
            </Link>
          )}
        </>
      )}

      {status === 'approved' && (
        <>
          <Text style={styles.paragraph}>
            🎉 Congratulations! You've been approved to join Waffles & House!
          </Text>

          <Text style={styles.paragraph}>
            Welcome to the family! To complete your membership, please submit your
            dues using the link below.
          </Text>

          {paymentLink && (
            <Link href={paymentLink} style={styles.button}>
              Pay Dues
            </Link>
          )}

          <Text style={styles.paragraph}>
            Once your payment is processed, you'll have full access to the member
            portal where you can sign up for shifts, view camp documents, and
            connect with other members.
          </Text>
        </>
      )}

      {status === 'rejected' && (
        <>
          <Text style={styles.paragraph}>
            Thank you for your interest in Waffles & House. After careful
            consideration, we've decided not to move forward with your application
            at this time.
          </Text>

          {rejectionReason && (
            <Section style={styles.highlight}>
              <Text style={{ ...styles.paragraph, margin: 0 }}>
                {rejectionReason}
              </Text>
            </Section>
          )}

          <Text style={styles.paragraph}>
            We appreciate you taking the time to apply. We encourage you to
            explore other camps that might be a better fit for what you're
            looking for.
          </Text>
        </>
      )}

      <Text style={styles.paragraph}>
        See you on the playa! 🌵
      </Text>
    </BaseTemplate>
  );
}
```

**Step 8: Create broadcast template**

```typescript
// src/lib/email/templates/broadcast.tsx
import { Text, Section } from '@react-email/components';
import { BaseTemplate, styles } from './base-template';

interface BroadcastEmailProps {
  firstName: string;
  subject: string;
  body: string;
}

export function BroadcastEmail({
  firstName,
  subject,
  body,
}: BroadcastEmailProps) {
  // Replace template variables
  const processedBody = body.replace(/\{\{first_name\}\}/g, firstName);

  return (
    <BaseTemplate preview={subject}>
      <Text style={styles.heading}>{subject}</Text>

      <Text style={styles.paragraph}>
        Hi {firstName},
      </Text>

      {/* Render body as multiple paragraphs */}
      {processedBody.split('\n\n').map((paragraph, i) => (
        <Text key={i} style={styles.paragraph}>
          {paragraph}
        </Text>
      ))}
    </BaseTemplate>
  );
}
```

**Step 9: Add environment variables**

Add to `.env.example`:
```
RESEND_API_KEY=
EMAIL_FROM=noreply@wafflecamp.com
EMAIL_FROM_NAME=Waffles & House
```

**Step 10: Commit**

```bash
git add src/lib/email .env.example
git commit -m "feat: add email client and template system with Resend"
```

---

## Task 2: Admin Email Broadcasts

**Files:**
- Create: `src/app/(portal)/admin/email/page.tsx`
- Create: `src/app/(portal)/admin/email/actions.ts`
- Create: `src/app/(portal)/admin/email/history/page.tsx`
- Create: `src/components/admin/broadcast-composer.tsx`

**Step 1: Create broadcast actions**

```typescript
// src/app/(portal)/admin/email/actions.ts
'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';
import { sendBulkEmails } from '@/lib/email/client';
import { BroadcastEmail } from '@/lib/email/templates/broadcast';

export type FilterCriteria = {
  status?: string[];
  paymentStatus?: string[];
  isAttending?: boolean;
  isBuildWeek?: boolean;
};

export async function getFilteredRecipients(criteria: FilterCriteria) {
  const supabase = await createClient();

  let query = supabase.from('members').select('id, name, email');

  if (criteria.status?.length) {
    query = query.in('status', criteria.status);
  }

  if (criteria.paymentStatus?.length) {
    query = query.in('payment_status', criteria.paymentStatus);
  }

  if (criteria.isAttending !== undefined) {
    query = query.eq('is_attending_this_year', criteria.isAttending);
  }

  if (criteria.isBuildWeek !== undefined) {
    query = query.eq('is_build_week', criteria.isBuildWeek);
  }

  const { data, error } = await query;

  if (error) throw error;
  return data || [];
}

export async function sendBroadcast(formData: FormData) {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return { error: 'Not authenticated' };

  const { data: admin } = await supabase
    .from('members')
    .select('id')
    .eq('auth_user_id', user.id)
    .single();

  if (!admin) return { error: 'Admin not found' };

  const subject = formData.get('subject') as string;
  const body = formData.get('body') as string;
  const filterJson = formData.get('filter') as string;
  const filter: FilterCriteria = filterJson ? JSON.parse(filterJson) : {};

  // Get recipients
  const recipients = await getFilteredRecipients(filter);

  if (recipients.length === 0) {
    return { error: 'No recipients match the filter criteria' };
  }

  const year = new Date().getFullYear();

  // Create broadcast record
  const { data: broadcast, error: broadcastError } = await supabase
    .from('email_broadcasts')
    .insert({
      subject,
      body,
      filter_criteria: filter,
      sent_by: admin.id,
      recipient_count: recipients.length,
      year,
    })
    .select()
    .single();

  if (broadcastError) return { error: broadcastError.message };

  // Prepare emails
  const emails = recipients.map((r) => ({
    to: r.email,
    subject,
    react: BroadcastEmail({
      firstName: r.name.split(' ')[0],
      subject,
      body,
    }),
    memberId: r.id,
  }));

  // Send emails
  const result = await sendBulkEmails(emails, 'broadcast', broadcast.id);

  // Update broadcast with sent timestamp
  await supabase
    .from('email_broadcasts')
    .update({ sent_at: new Date().toISOString() })
    .eq('id', broadcast.id);

  revalidatePath('/admin/email');
  revalidatePath('/admin/email/history');

  return {
    success: true,
    sent: result.succeeded,
    failed: result.failed,
    total: result.total,
  };
}
```

**Step 2: Create broadcast composer component**

```typescript
// src/components/admin/broadcast-composer.tsx
'use client';

import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { sendBroadcast, getFilteredRecipients, FilterCriteria } from '@/app/(portal)/admin/email/actions';

export function BroadcastComposer() {
  const [loading, setLoading] = useState(false);
  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [result, setResult] = useState<{ sent?: number; failed?: number; error?: string } | null>(null);

  const [filter, setFilter] = useState<FilterCriteria>({
    status: ['active'],
    isAttending: true,
  });

  async function handlePreview() {
    try {
      const recipients = await getFilteredRecipients(filter);
      setPreviewCount(recipients.length);
    } catch {
      setPreviewCount(0);
    }
  }

  async function handleSubmit(formData: FormData) {
    if (!confirm(`Send this email to ${previewCount} recipients?`)) return;

    setLoading(true);
    setResult(null);

    formData.set('filter', JSON.stringify(filter));
    const res = await sendBroadcast(formData);

    setLoading(false);
    setResult(res);
  }

  return (
    <div className="grid md:grid-cols-3 gap-6">
      <div className="md:col-span-2">
        <Card>
          <CardHeader>
            <CardTitle>Compose Broadcast</CardTitle>
          </CardHeader>
          <CardContent>
            <form action={handleSubmit} className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="subject">Subject</Label>
                <Input id="subject" name="subject" required />
              </div>

              <div className="space-y-2">
                <Label htmlFor="body">Message</Label>
                <Textarea
                  id="body"
                  name="body"
                  rows={12}
                  required
                  placeholder="Write your message here. Use {{first_name}} to personalize."
                />
                <p className="text-xs text-muted-foreground">
                  Available variables: {"{{first_name}}"}, {"{{dues_owed}}"}
                </p>
              </div>

              {result?.error && (
                <div className="bg-destructive/10 text-destructive p-3 rounded">
                  {result.error}
                </div>
              )}

              {result?.sent !== undefined && (
                <div className="bg-green-50 text-green-800 p-3 rounded">
                  Sent {result.sent} emails successfully
                  {result.failed ? `, ${result.failed} failed` : ''}.
                </div>
              )}

              <div className="flex gap-2">
                <Button type="submit" disabled={loading || !previewCount}>
                  {loading ? 'Sending...' : `Send to ${previewCount ?? '?'} recipients`}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>

      <div>
        <Card>
          <CardHeader>
            <CardTitle>Recipients</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  id="active"
                  checked={filter.status?.includes('active')}
                  onCheckedChange={(checked) => {
                    setFilter((f) => ({
                      ...f,
                      status: checked
                        ? [...(f.status || []), 'active']
                        : f.status?.filter((s) => s !== 'active'),
                    }));
                    setPreviewCount(null);
                  }}
                />
                <Label htmlFor="active">Active members</Label>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="approved"
                  checked={filter.status?.includes('approved')}
                  onCheckedChange={(checked) => {
                    setFilter((f) => ({
                      ...f,
                      status: checked
                        ? [...(f.status || []), 'approved']
                        : f.status?.filter((s) => s !== 'approved'),
                    }));
                    setPreviewCount(null);
                  }}
                />
                <Label htmlFor="approved">Approved (pending payment)</Label>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="attending"
                  checked={filter.isAttending === true}
                  onCheckedChange={(checked) => {
                    setFilter((f) => ({
                      ...f,
                      isAttending: checked ? true : undefined,
                    }));
                    setPreviewCount(null);
                  }}
                />
                <Label htmlFor="attending">Attending this year</Label>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="buildweek"
                  checked={filter.isBuildWeek === true}
                  onCheckedChange={(checked) => {
                    setFilter((f) => ({
                      ...f,
                      isBuildWeek: checked ? true : undefined,
                    }));
                    setPreviewCount(null);
                  }}
                />
                <Label htmlFor="buildweek">Build week only</Label>
              </div>

              <div className="flex items-center gap-2">
                <Checkbox
                  id="unpaid"
                  checked={filter.paymentStatus?.includes('unpaid')}
                  onCheckedChange={(checked) => {
                    setFilter((f) => ({
                      ...f,
                      paymentStatus: checked
                        ? [...(f.paymentStatus || []), 'unpaid', 'partial']
                        : undefined,
                    }));
                    setPreviewCount(null);
                  }}
                />
                <Label htmlFor="unpaid">Unpaid/partial only</Label>
              </div>
            </div>

            <Button
              type="button"
              variant="outline"
              onClick={handlePreview}
              className="w-full"
            >
              Preview Recipients
            </Button>

            {previewCount !== null && (
              <div className="text-center">
                <Badge variant="secondary" className="text-lg px-4 py-2">
                  {previewCount} recipients
                </Badge>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
```

**Step 3: Create admin email page**

```typescript
// src/app/(portal)/admin/email/page.tsx
import { BroadcastComposer } from '@/components/admin/broadcast-composer';
import { Button } from '@/components/ui/button';
import Link from 'next/link';

export default function AdminEmailPage() {
  return (
    <div className="container py-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Email Broadcasts</h1>
        <Button variant="outline" asChild>
          <Link href="/admin/email/history">View History</Link>
        </Button>
      </div>

      <BroadcastComposer />
    </div>
  );
}
```

**Step 4: Create email history page**

```typescript
// src/app/(portal)/admin/email/history/page.tsx
import { createClient } from '@/lib/supabase/server';
import { Badge } from '@/components/ui/badge';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';

export default async function EmailHistoryPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  const { data: broadcasts } = await supabase
    .from('email_broadcasts')
    .select(`
      id,
      subject,
      sent_at,
      recipient_count,
      sent_by_member:members!sent_by(name)
    `)
    .eq('year', year)
    .order('sent_at', { ascending: false });

  return (
    <div className="container py-6 space-y-6">
      <h1 className="text-2xl font-bold">Email History</h1>

      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Subject</TableHead>
            <TableHead>Sent By</TableHead>
            <TableHead>Recipients</TableHead>
            <TableHead>Sent At</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {broadcasts?.map((b) => (
            <TableRow key={b.id}>
              <TableCell className="font-medium">{b.subject}</TableCell>
              <TableCell>{b.sent_by_member?.name || 'Unknown'}</TableCell>
              <TableCell>
                <Badge variant="outline">{b.recipient_count}</Badge>
              </TableCell>
              <TableCell>
                {b.sent_at
                  ? new Date(b.sent_at).toLocaleString()
                  : 'Draft'}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
```

**Step 5: Commit**

```bash
git add src/app/\(portal\)/admin/email src/components/admin/broadcast-composer.tsx
git commit -m "feat: add admin email broadcast system with filtering"
```

---

## Task 3: Automated Email Reminders

**Files:**
- Create: `src/app/api/cron/reminders/route.ts`
- Create: `src/lib/email/send-reminders.ts`

**Step 1: Create reminder sending logic**

```typescript
// src/lib/email/send-reminders.ts
import { createClient } from '@/lib/supabase/server';
import { sendEmail } from './client';
import { PaymentReminderEmail } from './templates/payment-reminder';
import { ShiftReminderEmail } from './templates/shift-reminder';
import { DocumentReminderEmail } from './templates/document-reminder';

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://wafflecamp.com';
const PAYMENT_URL = process.env.NEXT_PUBLIC_GIVEBUTTER_URL || `${BASE_URL}/member/payments`;

export async function sendPaymentReminders() {
  const supabase = await createClient();

  // Get members with unpaid balances
  const { data: members } = await supabase
    .from('members')
    .select('id, name, email, amount_owed, amount_paid')
    .in('status', ['approved', 'active'])
    .in('payment_status', ['unpaid', 'partial']);

  if (!members?.length) return { sent: 0 };

  let sent = 0;

  for (const member of members) {
    const balance = (member.amount_owed || 0) - (member.amount_paid || 0);
    if (balance <= 0) continue;

    const result = await sendEmail({
      to: member.email,
      subject: `Payment Reminder: $${balance.toFixed(2)} due`,
      react: PaymentReminderEmail({
        firstName: member.name.split(' ')[0],
        amountOwed: balance,
        dueDate: 'ASAP', // Would fetch from important_dates
        paymentUrl: PAYMENT_URL,
      }),
      memberId: member.id,
      emailType: 'payment_reminder',
    });

    if (result.success) sent++;
  }

  return { sent };
}

export async function sendShiftReminders() {
  const supabase = await createClient();

  // Get shifts for tomorrow
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowStr = tomorrow.toISOString().split('T')[0];

  const { data: signups } = await supabase
    .from('shift_signups')
    .select(`
      id,
      member:members(id, name, email),
      shift:shifts(
        shift_date,
        start_time,
        end_time,
        shift_type:shift_types(name)
      )
    `)
    .eq('shift.shift_date', tomorrowStr)
    .eq('status', 'signed_up');

  if (!signups?.length) return { sent: 0 };

  let sent = 0;

  for (const signup of signups) {
    if (!signup.member || !signup.shift) continue;

    const result = await sendEmail({
      to: signup.member.email,
      subject: `Shift Reminder: ${signup.shift.shift_type?.name} tomorrow`,
      react: ShiftReminderEmail({
        firstName: signup.member.name.split(' ')[0],
        shiftType: signup.shift.shift_type?.name || 'Shift',
        shiftDate: new Date(signup.shift.shift_date).toLocaleDateString('en-US', {
          weekday: 'long',
          month: 'long',
          day: 'numeric',
        }),
        startTime: signup.shift.start_time?.slice(0, 5) || '',
        endTime: signup.shift.end_time?.slice(0, 5) || '',
      }),
      memberId: signup.member.id,
      emailType: 'shift_reminder',
    });

    if (result.success) sent++;
  }

  return { sent };
}

export async function sendDocumentReminders() {
  const supabase = await createClient();
  const today = new Date();
  const year = today.getFullYear();

  // Get documents with deadlines
  const { data: documents } = await supabase
    .from('documents')
    .select('id, name, deadline')
    .eq('document_type', 'required')
    .eq('is_active', true)
    .eq('year', year)
    .not('deadline', 'is', null);

  if (!documents?.length) return { sent: 0 };

  let sent = 0;

  for (const doc of documents) {
    const deadline = new Date(doc.deadline);
    const daysUntil = Math.ceil(
      (deadline.getTime() - today.getTime()) / (1000 * 60 * 60 * 24)
    );

    // Determine reminder type
    let reminderType: 'initial' | '7day' | '3day' | '1day' | 'overdue' | null = null;
    if (daysUntil < 0) reminderType = 'overdue';
    else if (daysUntil === 1) reminderType = '1day';
    else if (daysUntil === 3) reminderType = '3day';
    else if (daysUntil === 7) reminderType = '7day';

    if (!reminderType) continue;

    // Get members who haven't signed
    const { data: unsignedMembers } = await supabase
      .from('members')
      .select(`
        id,
        name,
        email,
        document_signatures!left(document_id)
      `)
      .eq('status', 'active');

    const membersToRemind = (unsignedMembers || []).filter(
      (m) => !m.document_signatures?.some((s: any) => s.document_id === doc.id)
    );

    for (const member of membersToRemind) {
      // Check if already sent this reminder type
      const { data: existingReminder } = await supabase
        .from('document_reminders')
        .select('id')
        .eq('document_id', doc.id)
        .eq('member_id', member.id)
        .eq('reminder_type', reminderType)
        .single();

      if (existingReminder) continue;

      const result = await sendEmail({
        to: member.email,
        subject: `Action Required: Sign ${doc.name}`,
        react: DocumentReminderEmail({
          firstName: member.name.split(' ')[0],
          documentName: doc.name,
          deadline: deadline.toLocaleDateString(),
          signUrl: `${BASE_URL}/member/documents`,
          reminderType,
        }),
        memberId: member.id,
        emailType: 'document_reminder',
      });

      if (result.success) {
        sent++;
        // Record the reminder
        await supabase.from('document_reminders').insert({
          document_id: doc.id,
          member_id: member.id,
          reminder_type: reminderType,
        });
      }
    }
  }

  return { sent };
}
```

**Step 2: Create cron endpoint**

```typescript
// src/app/api/cron/reminders/route.ts
import { NextRequest, NextResponse } from 'next/server';
import {
  sendPaymentReminders,
  sendShiftReminders,
  sendDocumentReminders,
} from '@/lib/email/send-reminders';

export async function GET(request: NextRequest) {
  // Verify cron secret
  const authHeader = request.headers.get('authorization');
  const cronSecret = process.env.CRON_SECRET;

  if (cronSecret && authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const [payments, shifts, documents] = await Promise.all([
      sendPaymentReminders(),
      sendShiftReminders(),
      sendDocumentReminders(),
    ]);

    return NextResponse.json({
      success: true,
      sent: {
        payments: payments.sent,
        shifts: shifts.sent,
        documents: documents.sent,
      },
    });
  } catch (error) {
    console.error('Cron reminder error:', error);
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
```

**Step 3: Create vercel.json for cron**

```json
{
  "crons": [
    {
      "path": "/api/cron/reminders",
      "schedule": "0 9 * * *"
    }
  ]
}
```

**Step 4: Add environment variable**

Add to `.env.example`:
```
CRON_SECRET=
NEXT_PUBLIC_APP_URL=
```

**Step 5: Commit**

```bash
git add src/app/api/cron/reminders src/lib/email/send-reminders.ts vercel.json .env.example
git commit -m "feat: add automated email reminders for payments, shifts, and documents"
```

---

## Task 4: Navigation & Layout Polish

**Files:**
- Create: `src/components/nav/admin-nav.tsx`
- Create: `src/components/nav/member-nav.tsx`
- Modify: `src/app/(portal)/admin/layout.tsx`
- Modify: `src/app/(portal)/member/layout.tsx`

**Step 1: Create admin navigation**

```typescript
// src/components/nav/admin-nav.tsx
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  Users,
  FileText,
  Home,
  Calendar,
  Mail,
  Settings,
  CreditCard,
  Layers,
} from 'lucide-react';

const navItems = [
  { href: '/admin/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/admin/applications', label: 'Applications', icon: FileText },
  { href: '/admin/members', label: 'Members', icon: Users },
  { href: '/admin/payments', label: 'Payments', icon: CreditCard },
  { href: '/admin/shelters', label: 'Shelters', icon: Home },
  { href: '/admin/pods', label: 'Pods', icon: Layers },
  { href: '/admin/shifts', label: 'Shifts', icon: Calendar },
  { href: '/admin/documents', label: 'Documents', icon: FileText },
  { href: '/admin/email', label: 'Email', icon: Mail },
];

const settingsItems = [
  { href: '/admin/settings/fees', label: 'Fee Tiers' },
  { href: '/admin/settings/pricing', label: 'Pricing Windows' },
  { href: '/admin/settings/discounts', label: 'Discount Codes' },
  { href: '/admin/settings/dates', label: 'Important Dates' },
];

export function AdminNav() {
  const pathname = usePathname();

  return (
    <nav className="w-64 border-r bg-muted/30 p-4 space-y-6">
      <div className="px-2">
        <Link href="/admin/dashboard" className="flex items-center gap-2 font-bold text-lg">
          🧇 Admin Portal
        </Link>
      </div>

      <div className="space-y-1">
        {navItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors',
              pathname === item.href || pathname.startsWith(item.href + '/')
                ? 'bg-primary text-primary-foreground'
                : 'hover:bg-muted'
            )}
          >
            <item.icon className="h-4 w-4" />
            {item.label}
          </Link>
        ))}
      </div>

      <div className="space-y-1">
        <div className="flex items-center gap-3 px-3 py-2 text-sm font-medium text-muted-foreground">
          <Settings className="h-4 w-4" />
          Settings
        </div>
        {settingsItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'flex items-center gap-3 px-3 py-2 pl-10 rounded-md text-sm transition-colors',
              pathname === item.href
                ? 'bg-primary text-primary-foreground'
                : 'hover:bg-muted'
            )}
          >
            {item.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
```

**Step 2: Create member navigation**

```typescript
// src/components/nav/member-nav.tsx
'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import {
  LayoutDashboard,
  User,
  Calendar,
  Home,
  FileText,
  Users,
  CreditCard,
  Share2,
} from 'lucide-react';

const navItems = [
  { href: '/member/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/member/profile', label: 'Profile', icon: User },
  { href: '/member/payments', label: 'Payments', icon: CreditCard },
  { href: '/member/shelter', label: 'Shelter', icon: Home },
  { href: '/member/shifts', label: 'Shifts', icon: Calendar },
  { href: '/member/documents', label: 'Documents', icon: FileText },
  { href: '/member/referrals', label: 'Referrals', icon: Share2 },
  { href: '/member/directory', label: 'Directory', icon: Users },
];

export function MemberNav() {
  const pathname = usePathname();

  return (
    <nav className="w-64 border-r bg-muted/30 p-4 space-y-6">
      <div className="px-2">
        <Link href="/member/dashboard" className="flex items-center gap-2 font-bold text-lg">
          🧇 Member Portal
        </Link>
      </div>

      <div className="space-y-1">
        {navItems.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn(
              'flex items-center gap-3 px-3 py-2 rounded-md text-sm transition-colors',
              pathname === item.href || pathname.startsWith(item.href + '/')
                ? 'bg-primary text-primary-foreground'
                : 'hover:bg-muted'
            )}
          >
            <item.icon className="h-4 w-4" />
            {item.label}
          </Link>
        ))}
      </div>
    </nav>
  );
}
```

**Step 3: Create admin layout**

```typescript
// src/app/(portal)/admin/layout.tsx
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { AdminNav } from '@/components/nav/admin-nav';
import { Button } from '@/components/ui/button';
import { LogOut } from 'lucide-react';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: member } = await supabase
    .from('members')
    .select('role, name')
    .eq('auth_user_id', user.id)
    .single();

  if (!member || member.role !== 'admin') {
    redirect('/member/dashboard');
  }

  return (
    <div className="flex h-screen">
      <AdminNav />
      <div className="flex-1 flex flex-col">
        <header className="border-b px-6 py-3 flex items-center justify-between">
          <div />
          <div className="flex items-center gap-4">
            <span className="text-sm text-muted-foreground">
              {member.name}
            </span>
            <form action="/api/auth/signout" method="POST">
              <Button variant="ghost" size="sm">
                <LogOut className="h-4 w-4 mr-2" />
                Sign Out
              </Button>
            </form>
          </div>
        </header>
        <main className="flex-1 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
```

**Step 4: Create member layout**

```typescript
// src/app/(portal)/member/layout.tsx
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { MemberNav } from '@/components/nav/member-nav';
import { Button } from '@/components/ui/button';
import { LogOut, Shield } from 'lucide-react';
import Link from 'next/link';

export default async function MemberLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: member } = await supabase
    .from('members')
    .select('role, name, status')
    .eq('auth_user_id', user.id)
    .single();

  if (!member) redirect('/apply');
  if (member.status === 'registered') redirect('/apply');

  return (
    <div className="flex h-screen">
      <MemberNav />
      <div className="flex-1 flex flex-col">
        <header className="border-b px-6 py-3 flex items-center justify-between">
          <div />
          <div className="flex items-center gap-4">
            {member.role === 'admin' && (
              <Button variant="outline" size="sm" asChild>
                <Link href="/admin/dashboard">
                  <Shield className="h-4 w-4 mr-2" />
                  Admin
                </Link>
              </Button>
            )}
            <span className="text-sm text-muted-foreground">
              {member.name}
            </span>
            <form action="/api/auth/signout" method="POST">
              <Button variant="ghost" size="sm">
                <LogOut className="h-4 w-4 mr-2" />
                Sign Out
              </Button>
            </form>
          </div>
        </header>
        <main className="flex-1 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
```

**Step 5: Create signout API route**

```typescript
// src/app/api/auth/signout/route.ts
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';

export async function POST() {
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect('/login');
}
```

**Step 6: Commit**

```bash
git add src/components/nav src/app/\(portal\)/admin/layout.tsx src/app/\(portal\)/member/layout.tsx src/app/api/auth/signout
git commit -m "feat: add polished navigation layouts for admin and member portals"
```

---

## Task 5: Dashboard Widgets

**Files:**
- Create: `src/app/(portal)/member/dashboard/page.tsx`
- Create: `src/app/(portal)/admin/dashboard/page.tsx`
- Create: `src/components/dashboard/member-dashboard.tsx`
- Create: `src/components/dashboard/admin-stats.tsx`

**Step 1: Create member dashboard**

```typescript
// src/app/(portal)/member/dashboard/page.tsx
import { createClient } from '@/lib/supabase/server';
import { redirect } from 'next/navigation';
import { ImportantDatesWidget } from '@/components/dashboard/important-dates-widget';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import Link from 'next/link';
import { AlertCircle, CheckCircle, Calendar, FileText, CreditCard } from 'lucide-react';

export default async function MemberDashboardPage() {
  const supabase = await createClient();

  const { data: { user } } = await supabase.auth.getUser();
  if (!user) redirect('/login');

  const { data: member } = await supabase
    .from('members')
    .select(`
      id,
      name,
      status,
      payment_status,
      amount_owed,
      amount_paid,
      is_attending_this_year,
      arrival_date,
      departure_date
    `)
    .eq('auth_user_id', user.id)
    .single();

  if (!member) redirect('/apply');

  const year = new Date().getFullYear();

  // Get upcoming shifts
  const { data: upcomingShifts } = await supabase
    .from('shift_signups')
    .select(`
      shift:shifts(
        shift_date,
        start_time,
        shift_type:shift_types(name)
      )
    `)
    .eq('member_id', member.id)
    .gte('shift.shift_date', new Date().toISOString().split('T')[0])
    .limit(3);

  // Get unsigned documents
  const { data: unsignedDocs } = await supabase
    .from('documents')
    .select(`
      id,
      name,
      document_signatures!left(id, member_id)
    `)
    .eq('document_type', 'required')
    .eq('is_active', true)
    .eq('year', year);

  const pendingDocs = unsignedDocs?.filter(
    (d) => !d.document_signatures?.some((s: any) => s.member_id === member.id)
  ) || [];

  // Get important dates
  const { data: importantDates } = await supabase
    .from('important_dates')
    .select('*')
    .eq('year', year)
    .eq('is_visible', true)
    .gte('date', new Date().toISOString().split('T')[0])
    .order('date', { ascending: true })
    .limit(5);

  const balance = (member.amount_owed || 0) - (member.amount_paid || 0);

  return (
    <div className="container py-6 space-y-6">
      <h1 className="text-2xl font-bold">Welcome, {member.name.split(' ')[0]}!</h1>

      {/* Alerts */}
      <div className="space-y-3">
        {balance > 0 && (
          <div className="flex items-center gap-3 p-4 bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800 rounded-lg">
            <CreditCard className="h-5 w-5 text-yellow-600" />
            <div className="flex-1">
              <p className="font-medium">Payment Due</p>
              <p className="text-sm text-muted-foreground">
                You have ${balance.toFixed(2)} outstanding.
              </p>
            </div>
            <Button size="sm" asChild>
              <Link href="/member/payments">Pay Now</Link>
            </Button>
          </div>
        )}

        {pendingDocs.length > 0 && (
          <div className="flex items-center gap-3 p-4 bg-blue-50 dark:bg-blue-900/20 border border-blue-200 dark:border-blue-800 rounded-lg">
            <FileText className="h-5 w-5 text-blue-600" />
            <div className="flex-1">
              <p className="font-medium">Documents Pending</p>
              <p className="text-sm text-muted-foreground">
                {pendingDocs.length} document(s) need your signature.
              </p>
            </div>
            <Button size="sm" variant="outline" asChild>
              <Link href="/member/documents">View</Link>
            </Button>
          </div>
        )}

        {!member.arrival_date && member.is_attending_this_year && (
          <div className="flex items-center gap-3 p-4 bg-muted rounded-lg">
            <AlertCircle className="h-5 w-5 text-muted-foreground" />
            <div className="flex-1">
              <p className="font-medium">Set Your Dates</p>
              <p className="text-sm text-muted-foreground">
                Please update your arrival and departure dates.
              </p>
            </div>
            <Button size="sm" variant="outline" asChild>
              <Link href="/member/profile">Update</Link>
            </Button>
          </div>
        )}
      </div>

      <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
        {/* Status Card */}
        <Card>
          <CardHeader>
            <CardTitle>Your Status</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Membership</span>
              <Badge>{member.status}</Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Payment</span>
              <Badge variant={member.payment_status === 'paid' ? 'default' : 'secondary'}>
                {member.payment_status}
              </Badge>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Attending</span>
              {member.is_attending_this_year ? (
                <CheckCircle className="h-5 w-5 text-green-600" />
              ) : (
                <span className="text-muted-foreground">TBD</span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Upcoming Shifts */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Calendar className="h-5 w-5" />
              Upcoming Shifts
            </CardTitle>
          </CardHeader>
          <CardContent>
            {upcomingShifts?.length ? (
              <div className="space-y-2">
                {upcomingShifts.map((s, i) => (
                  <div key={i} className="flex items-center justify-between text-sm">
                    <span>{s.shift?.shift_type?.name}</span>
                    <span className="text-muted-foreground">
                      {s.shift?.shift_date && new Date(s.shift.shift_date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground text-sm">No upcoming shifts.</p>
            )}
            <Button variant="outline" className="w-full mt-4" asChild>
              <Link href="/member/shifts">View All Shifts</Link>
            </Button>
          </CardContent>
        </Card>

        {/* Important Dates */}
        <ImportantDatesWidget dates={importantDates || []} />
      </div>
    </div>
  );
}
```

**Step 2: Create admin stats component**

```typescript
// src/components/dashboard/admin-stats.tsx
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Users, DollarSign, FileCheck, Calendar } from 'lucide-react';

interface AdminStatsProps {
  stats: {
    totalMembers: number;
    activeMembers: number;
    pendingApplications: number;
    totalCollected: number;
    totalOutstanding: number;
    documentCompletion: number;
    upcomingShifts: number;
  };
}

export function AdminStats({ stats }: AdminStatsProps) {
  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-medium">Members</CardTitle>
          <Users className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{stats.activeMembers}</div>
          <p className="text-xs text-muted-foreground">
            {stats.pendingApplications} pending
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-medium">Collected</CardTitle>
          <DollarSign className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">
            ${stats.totalCollected.toLocaleString()}
          </div>
          <p className="text-xs text-muted-foreground">
            ${stats.totalOutstanding.toLocaleString()} outstanding
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-medium">Documents</CardTitle>
          <FileCheck className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{stats.documentCompletion}%</div>
          <p className="text-xs text-muted-foreground">completion rate</p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-sm font-medium">Shifts</CardTitle>
          <Calendar className="h-4 w-4 text-muted-foreground" />
        </CardHeader>
        <CardContent>
          <div className="text-2xl font-bold">{stats.upcomingShifts}</div>
          <p className="text-xs text-muted-foreground">upcoming</p>
        </CardContent>
      </Card>
    </div>
  );
}
```

**Step 3: Create admin dashboard**

```typescript
// src/app/(portal)/admin/dashboard/page.tsx
import { createClient } from '@/lib/supabase/server';
import { AdminStats } from '@/components/dashboard/admin-stats';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import Link from 'next/link';

export default async function AdminDashboardPage() {
  const supabase = await createClient();
  const year = new Date().getFullYear();

  // Get member counts
  const { count: totalMembers } = await supabase
    .from('members')
    .select('*', { count: 'exact', head: true });

  const { count: activeMembers } = await supabase
    .from('members')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'active');

  const { count: pendingApplications } = await supabase
    .from('applications')
    .select('*', { count: 'exact', head: true })
    .eq('status', 'pending')
    .eq('year', year);

  // Get payment stats
  const { data: members } = await supabase
    .from('members')
    .select('amount_owed, amount_paid')
    .in('status', ['approved', 'active']);

  const totalCollected = members?.reduce((sum, m) => sum + (m.amount_paid || 0), 0) || 0;
  const totalOwed = members?.reduce((sum, m) => sum + (m.amount_owed || 0), 0) || 0;
  const totalOutstanding = totalOwed - totalCollected;

  // Get document completion
  const { data: docs } = await supabase
    .from('documents')
    .select('id, document_signatures(count)')
    .eq('document_type', 'required')
    .eq('is_active', true)
    .eq('year', year);

  const totalSignatures = docs?.reduce(
    (sum, d) => sum + (d.document_signatures?.[0]?.count || 0),
    0
  ) || 0;
  const expectedSignatures = (docs?.length || 0) * (activeMembers || 0);
  const documentCompletion = expectedSignatures > 0
    ? Math.round((totalSignatures / expectedSignatures) * 100)
    : 0;

  // Get upcoming shifts count
  const { count: upcomingShifts } = await supabase
    .from('shifts')
    .select('*', { count: 'exact', head: true })
    .gte('shift_date', new Date().toISOString().split('T')[0])
    .eq('year', year);

  // Get recent applications
  const { data: recentApps } = await supabase
    .from('applications')
    .select(`
      id,
      status,
      submitted_at,
      member:members(name, email)
    `)
    .eq('year', year)
    .order('submitted_at', { ascending: false })
    .limit(5);

  const stats = {
    totalMembers: totalMembers || 0,
    activeMembers: activeMembers || 0,
    pendingApplications: pendingApplications || 0,
    totalCollected,
    totalOutstanding,
    documentCompletion,
    upcomingShifts: upcomingShifts || 0,
  };

  return (
    <div className="container py-6 space-y-6">
      <h1 className="text-2xl font-bold">Admin Dashboard</h1>

      <AdminStats stats={stats} />

      <div className="grid md:grid-cols-2 gap-6">
        {/* Recent Applications */}
        <Card>
          <CardHeader>
            <CardTitle>Recent Applications</CardTitle>
          </CardHeader>
          <CardContent>
            {recentApps?.length ? (
              <div className="space-y-3">
                {recentApps.map((app) => (
                  <div key={app.id} className="flex items-center justify-between">
                    <div>
                      <p className="font-medium">{app.member?.name}</p>
                      <p className="text-sm text-muted-foreground">{app.member?.email}</p>
                    </div>
                    <Badge variant={app.status === 'pending' ? 'secondary' : 'outline'}>
                      {app.status}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted-foreground">No recent applications.</p>
            )}
            <Link
              href="/admin/applications"
              className="block mt-4 text-sm text-primary hover:underline"
            >
              View all applications →
            </Link>
          </CardContent>
        </Card>

        {/* Quick Actions */}
        <Card>
          <CardHeader>
            <CardTitle>Quick Actions</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            <Link
              href="/admin/email"
              className="block p-3 rounded-lg bg-muted hover:bg-muted/80 transition-colors"
            >
              <p className="font-medium">Send Broadcast</p>
              <p className="text-sm text-muted-foreground">Email all members</p>
            </Link>
            <Link
              href="/admin/shifts"
              className="block p-3 rounded-lg bg-muted hover:bg-muted/80 transition-colors"
            >
              <p className="font-medium">Manage Shifts</p>
              <p className="text-sm text-muted-foreground">View and create shifts</p>
            </Link>
            <Link
              href="/admin/payments"
              className="block p-3 rounded-lg bg-muted hover:bg-muted/80 transition-colors"
            >
              <p className="font-medium">Payment Overview</p>
              <p className="text-sm text-muted-foreground">Track collections</p>
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
```

**Step 4: Commit**

```bash
git add src/app/\(portal\)/member/dashboard src/app/\(portal\)/admin/dashboard src/components/dashboard/admin-stats.tsx
git commit -m "feat: add polished dashboards for members and admins"
```

---

## Summary

Phase 6 implements:

1. **Email Templates** - Reusable react-email templates for all notification types
2. **Email Broadcasts** - Admin can compose and send filtered mass emails
3. **Automated Reminders** - Cron job sends payment, shift, and document reminders
4. **Navigation Polish** - Sidebar navigation for admin and member portals
5. **Dashboard Widgets** - Member and admin dashboards with key stats and alerts

The email system uses Resend for delivery with full tracking in the database. Automated reminders run daily via Vercel Cron. Both dashboards surface actionable alerts and quick navigation to common tasks.

---

## Final Checklist

After completing all phases:

1. Run full test suite
2. Verify all migrations apply cleanly
3. Test authentication flow end-to-end
4. Test webhook endpoints with sample payloads
5. Verify email delivery in staging
6. Deploy to Vercel
7. Configure production environment variables
8. Set up Givebutter and Cal.com webhooks pointing to production
9. Seed initial admin account
10. Configure DNS and custom domain
