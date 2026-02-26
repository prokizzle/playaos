/**
 * Email template preview config: sample props and getElement() for server-side render.
 * Used by email admin actions and sync utilities. Do not import in client components.
 */

import type React from "react";

import { ApplicationMessage } from "@/lib/email/templates/application-message";
import { ApplicationReceivedEmail } from "@/lib/email/templates/application-received";
import { ApplicationStatusEmail } from "@/lib/email/templates/application-status";
import { BroadcastEmail } from "@/lib/email/templates/broadcast";
import { BulkImportWelcomeEmail } from "@/lib/email/templates/bulk-import-welcome";
import { ChatGroupInvitationEmail } from "@/lib/email/templates/chat-group-invitation";
import { DocumentReminderEmail } from "@/lib/email/templates/document-reminder";
import { DonationThanksEmail } from "@/lib/email/templates/donation-thanks";
import { InterviewCancellationEmail } from "@/lib/email/templates/interview-cancellation";
import { InterviewConfirmationEmail } from "@/lib/email/templates/interview-confirmation";
import { InterviewReplyForwardEmail } from "@/lib/email/templates/interview-reply-forward";
import { InterviewerAssignedEmail } from "@/lib/email/templates/interviewer-assigned";
import { KitchenBriefingEmail } from "@/lib/email/templates/kitchen-briefing";
import { MemberChangeNotificationEmail } from "@/lib/email/templates/member-change-notification";
import { NewApplicantNotificationEmail } from "@/lib/email/templates/new-applicant-notification";
import { OnboardingReminderEmail } from "@/lib/email/templates/onboarding-reminder";
import { PaymentConfirmationEmail } from "@/lib/email/templates/payment-confirmation";
import { PaymentReminderEmail } from "@/lib/email/templates/payment-reminder";
import { ShiftAssignmentNotificationEmail } from "@/lib/email/templates/shift-assignment-notification";
import { ShiftReminderEmail } from "@/lib/email/templates/shift-reminder";
import { TravelDateNudgeEmail } from "@/lib/email/templates/travel-date-nudge";
import type { EmailBaseContent } from "@/lib/storyblok/email-content";

import type { EmailPreviewId } from "./preview-metadata";

export interface PreviewRenderOptions {
  baseContent?: EmailBaseContent | null;
}

export interface EmailPreviewTemplate {
  id: EmailPreviewId;
  getElement: (opts?: PreviewRenderOptions) => React.ReactElement;
}

const SAMPLE_DATE = new Date("2025-03-15T18:00:00Z");

export const EMAIL_PREVIEW_TEMPLATES: EmailPreviewTemplate[] = [
  {
    id: "application_received",
    getElement: ({ baseContent } = {}) => <ApplicationReceivedEmail firstName="Jordan" baseContent={baseContent} />,
  },
  {
    id: "application_message",
    getElement: ({ baseContent } = {}) => (
      <ApplicationMessage
        applicantName="Jordan"
        subject="Quick question about your application"
        body="Hi Jordan!\n\nThanks for applying to Waffles & House. We noticed you mentioned you're a first-time burner - that's awesome!\n\nCould you tell us a bit more about your preparation plans? We want to make sure you have a great first burn.\n\nCheers,\nThe Membership Team"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "first_time_burner",
    getElement: ({ baseContent } = {}) => (
      <ApplicationMessage
        applicantName="Jordan"
        subject="Quick question about your application"
        body={`Thanks for applying to Waffles & House. We noticed you mentioned that you're a first-time burner - that's awesome! Could you tell us a bit more about your preparation plans? We want to make sure you have a great first burn.

Cheers, The Membership Team`}
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "application_status_invite",
    getElement: ({ baseContent } = {}) => (
      <ApplicationStatusEmail
        firstName="Jordan"
        status="invite_sent"
        interviewLink="https://calendly.com/waffles/interview"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "application_status_invite_manual",
    getElement: ({ baseContent } = {}) => (
      <ApplicationStatusEmail firstName="Jordan" status="invite_sent" replyToSchedule baseContent={baseContent} />
    ),
  },
  {
    id: "application_status_approved",
    getElement: ({ baseContent } = {}) => (
      <ApplicationStatusEmail
        firstName="Jordan"
        status="approved"
        paymentLink="https://waffles.camp/member/pay-dues"
        whatsappUrl="https://chat.whatsapp.com/abc123"
        meownualUrl="https://docs.google.com/document/d/meownual"
        instagramUrl="https://instagram.com/wafflesandhouse"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "application_status_waitlisted",
    getElement: ({ baseContent } = {}) => (
      <ApplicationStatusEmail firstName="Jordan" status="waitlisted" baseContent={baseContent} />
    ),
  },
  {
    id: "application_status_rejected",
    getElement: ({ baseContent } = {}) => (
      <ApplicationStatusEmail firstName="Jordan" status="rejected" baseContent={baseContent} />
    ),
  },
  {
    id: "interviewer_assigned",
    getElement: ({ baseContent } = {}) => (
      <InterviewerAssignedEmail
        interviewerFirstName="Rowan"
        applicantName="Jordan Chen"
        applicationUrl="https://waffles.camp/admin/applications/abc123"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "interview_confirmation_candidate",
    getElement: ({ baseContent } = {}) => (
      <InterviewConfirmationEmail
        candidateName="Jordan"
        interviewerName="Rowan Martinez"
        startsAt={SAMPLE_DATE}
        timezone="America/Los_Angeles"
        meetLink="https://meet.google.com/abc-defg-hij"
        duration={30}
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "interview_confirmation_interviewer",
    getElement: ({ baseContent } = {}) => (
      <InterviewConfirmationEmail
        candidateName="Jordan Chen"
        interviewerName="Rowan"
        startsAt={SAMPLE_DATE}
        timezone="America/Los_Angeles"
        meetLink="https://meet.google.com/abc-defg-hij"
        duration={30}
        isInterviewerCopy
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "interview_cancellation_candidate",
    getElement: ({ baseContent } = {}) => (
      <InterviewCancellationEmail
        candidateName="Jordan"
        wasAt={SAMPLE_DATE}
        timezone="America/Los_Angeles"
        rebookUrl="https://calendly.com/waffles/interview"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "interview_cancellation_interviewer",
    getElement: ({ baseContent } = {}) => (
      <InterviewCancellationEmail
        candidateName="Jordan Chen"
        wasAt={SAMPLE_DATE}
        timezone="America/Los_Angeles"
        isInterviewerCopy
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "interview_reply_forward",
    getElement: ({ baseContent } = {}) => (
      <InterviewReplyForwardEmail
        fromEmail="jordan@example.com"
        subject="Re: Your Waffles & House Interview"
        messageBody="Hi!\n\nThank you so much for the invite! I'm really excited about potentially joining the camp.\n\nHere are some times that work for me next week:\n- Tuesday 3-5pm PT\n- Wednesday 2-4pm PT\n- Friday any time after 1pm PT\n\nLet me know what works best!\n\nJordan"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "payment_reminder",
    getElement: ({ baseContent } = {}) => (
      <PaymentReminderEmail
        firstName="Jordan"
        amountOwed={1495}
        dueDate="June 1, 2025"
        paymentUrl="https://waffles.camp/member/pay-dues"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "payment_confirmation_partial",
    getElement: ({ baseContent } = {}) => (
      <PaymentConfirmationEmail
        firstName="Jordan"
        amount={500}
        isFullyPaid={false}
        portalUrl="https://waffles.camp/member/pay-dues"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "payment_confirmation_full",
    getElement: ({ baseContent } = {}) => (
      <PaymentConfirmationEmail
        firstName="Jordan"
        amount={1495}
        isFullyPaid
        portalUrl="https://waffles.camp/member"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "shift_assignment_notification",
    getElement: ({ baseContent } = {}) => (
      <ShiftAssignmentNotificationEmail
        firstName="Jordan"
        shifts={[
          {
            shiftType: "Waffle Shift",
            shiftDate: "Wednesday, August 27",
            startTime: "9:00 AM",
            endTime: "12:00 PM",
            role: "grill_master",
          },
          {
            shiftType: "Dinner Shift",
            shiftDate: "Thursday, August 28",
            startTime: "6:00 PM",
            endTime: "9:00 PM",
          },
        ]}
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "shift_reminder",
    getElement: ({ baseContent } = {}) => (
      <ShiftReminderEmail
        firstName="Jordan"
        shiftType="Waffle Shift"
        shiftDate="Wednesday, August 27"
        startTime="9:00 AM"
        endTime="12:00 PM"
        location="Camp Kitchen"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "document_reminder_initial",
    getElement: ({ baseContent } = {}) => (
      <DocumentReminderEmail
        firstName="Jordan"
        documentName="2025 Liability Waiver"
        deadline="July 1, 2025"
        signUrl="https://waffles.camp/member/documents"
        reminderType="initial"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "document_reminder_overdue",
    getElement: ({ baseContent } = {}) => (
      <DocumentReminderEmail
        firstName="Jordan"
        documentName="2025 Liability Waiver"
        deadline="July 1, 2025"
        signUrl="https://waffles.camp/member/documents"
        reminderType="overdue"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "chat_group_invitation",
    getElement: ({ baseContent } = {}) => (
      <ChatGroupInvitationEmail
        firstName="Jordan"
        groupName="Waffles 2025"
        platform="whatsapp"
        description="The main camp chat for coordinating logistics, sharing updates, and getting hyped!"
        inviteLink="https://chat.whatsapp.com/abc123"
        invitedByName="Rowan"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "kitchen_briefing",
    getElement: ({ baseContent } = {}) => (
      <KitchenBriefingEmail
        date="Wednesday, August 27"
        briefingContent={`Good morning, Waffles!

Today's Menu:
- Breakfast: Classic waffles with fresh berries and maple syrup
- Special: Savory bacon cheddar waffles (limited quantity)

Prep Notes:
- Expected headcount: ~45 people
- Batter prep starts at 7:30 AM
- Berry station needs restocking from cooler B
- Remember to check propane levels before service

Today's Shift Team:
- Lead: Rowan P.
- Grill: Jordan C., Alex T.
- Toppings: Sam R.

Have a great shift!`}
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "broadcast",
    getElement: ({ baseContent } = {}) => (
      <BroadcastEmail
        firstName="Jordan"
        subject="Important: Camp Meeting This Sunday"
        body={`Hey Waffles!

Quick heads up - we're having our final pre-burn camp meeting this Sunday at 2pm PT on Zoom.

We'll be covering:
• Final packing checklist review
• Caravan logistics and departure times
• Shift sign-ups (if you haven't already!)
• Q&A for first-time burners

The Zoom link will be posted in the WhatsApp group on Sunday morning.

See you there!`}
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "onboarding_reminder",
    getElement: ({ baseContent } = {}) => (
      <OnboardingReminderEmail
        firstName="Jordan"
        daysSinceApproval={7}
        pendingItems={[
          {
            title: "Join the WhatsApp Group",
            description: "Connect with your campmates and stay in the loop on all the pre-burn planning!",
            actionUrl: "https://chat.whatsapp.com/abc123",
            actionLabel: "Join WhatsApp",
          },
          {
            title: "Read the Meownual",
            description: "Our operations guide has everything you need to know about shifts, events, and camp life.",
            actionUrl: "https://docs.google.com/document/d/meownual",
            actionLabel: "Read Meownual",
          },
        ]}
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "travel_date_nudge",
    getElement: ({ baseContent } = {}) => (
      <TravelDateNudgeEmail
        firstName="Jordan"
        profileUrl="https://waffles.camp/member/profile"
        missingArrival
        missingDeparture
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "bulk_import_welcome",
    getElement: ({ baseContent } = {}) => <BulkImportWelcomeEmail firstName="Jordan" baseContent={baseContent} />,
  },
  {
    id: "donation_thanks",
    getElement: ({ baseContent } = {}) => (
      <DonationThanksEmail firstName="Jordan" amount={50} baseContent={baseContent} />
    ),
  },
  {
    id: "member_change_notification",
    getElement: ({ baseContent } = {}) => (
      <MemberChangeNotificationEmail
        memberName="Jordan Chen"
        changeType="Shelter"
        changeDetails={["Joined: Hexayurt A", "Arrival: Aug 25", "Departure: Sep 2"]}
        profileUrl="https://admin.wafflecamp.com/admin/members/usr-123"
        baseContent={baseContent}
      />
    ),
  },
  {
    id: "new_applicant_notification",
    getElement: ({ baseContent } = {}) => (
      <NewApplicantNotificationEmail
        applicantName="Jordan Chen"
        applicantEmail="jordan@example.com"
        applicationsUrl="https://admin.wafflecamp.com/admin/applications"
        baseContent={baseContent}
      />
    ),
  },
];
