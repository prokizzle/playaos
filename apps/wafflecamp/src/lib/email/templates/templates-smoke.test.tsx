import { render } from "@react-email/render";
import { afterEach, describe, expect, it } from "vitest";

import { ApplicationMessage } from "./application-message";
import { ApplicationReceivedEmail } from "./application-received";
import { ApplicationStatusEmail } from "./application-status";
import { BulkImportWelcomeEmail } from "./bulk-import-welcome";
import { ChatGroupInvitationEmail } from "./chat-group-invitation";
import { DocumentReminderEmail } from "./document-reminder";
import { DonationThanksEmail } from "./donation-thanks";
import { InterviewCancellationEmail } from "./interview-cancellation";
import { InterviewConfirmationEmail } from "./interview-confirmation";
import { InterviewReplyForwardEmail } from "./interview-reply-forward";
import { InterviewerAssignedEmail } from "./interviewer-assigned";
import { KitchenBriefingEmail } from "./kitchen-briefing";
import { MeetingInvitationEmail } from "./meeting-invitation";
import { MemberChangeNotificationEmail } from "./member-change-notification";
import { NewApplicantNotificationEmail } from "./new-applicant-notification";
import { OnboardingReminderEmail } from "./onboarding-reminder";
import { PaymentConfirmationEmail } from "./payment-confirmation";
import { PaymentReminderEmail } from "./payment-reminder";
import { ShelterJoinRequestEmail } from "./ShelterJoinRequestEmail";
import { ShelterPayerRequestEmail } from "./ShelterPayerRequestEmail";
import { ShiftAssignmentNotificationEmail } from "./shift-assignment-notification";
import { ShiftReminderEmail } from "./shift-reminder";
import { TicketInviteEmail } from "./ticket-invite";
import { TravelDateNudgeEmail } from "./travel-date-nudge";

describe("email templates smoke coverage", () => {
  afterEach(() => {
    delete process.env.NEXT_PUBLIC_APP_URL;
  });

  it("renders application invite variant with scheduling CTA", async () => {
    const html = await render(
      <ApplicationStatusEmail firstName="Waffle" status="invite_sent" interviewLink="https://cal.example.com/w" />,
    );

    expect(html).toContain("Application Update");
    expect(html).toContain("Pick a Time That Works for You");
    expect(html).toContain("cal.example.com");
  });

  it("renders application invite reply-to-schedule instructions", async () => {
    const html = await render(<ApplicationStatusEmail firstName="Waffle" status="invite_sent" replyToSchedule />);

    expect(html).toContain("How to schedule your call");
    expect(html).toContain("reply to this email");
  });

  it("renders approved variant with onboarding links", async () => {
    const html = await render(
      <ApplicationStatusEmail
        firstName="Waffle"
        status="approved"
        paymentLink="https://pay.example.com"
        whatsappUrl="https://chat.whatsapp.com/group"
        meownualUrl="https://docs.example.com/meownual"
        instagramUrl="https://instagram.com/wafflesandhouse"
      />,
    );

    expect(html).toContain("Choose Camp Investment");
    expect(html).toContain("Join WhatsApp Group");
    expect(html).toContain("Read the Meownual");
    expect(html).toContain("@wafflesandhouse");
  });

  it("renders meeting invitation with date options and location", async () => {
    const html = await render(
      <MeetingInvitationEmail
        firstName="Waffle"
        meetingTitle="Camp Orientation"
        meetingDescription="Please attend one slot."
        isMandatory
        dateOptions={[
          {
            starts_at: "2026-06-01T16:00:00.000Z",
            ends_at: "2026-06-01T17:00:00.000Z",
            location: "Zoom",
          },
        ]}
      />,
    );

    expect(html).toContain("Required Meeting");
    expect(html).toContain("Camp Orientation");
    expect(html).toContain("Location: <!-- -->Zoom");
    expect(html).toContain("RSVP Now");
  });

  it("renders shift assignment with role formatting", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail
        firstName="Waffle"
        shifts={[
          {
            shiftType: "Breakfast Shift",
            shiftDate: "Tuesday",
            startTime: "08:00",
            endTime: "10:00",
            role: "grill_master",
          },
        ]}
      />,
    );

    expect(html).toContain("Your Shift Assignments");
    expect(html).toContain("Breakfast Shift");
    expect(html).toContain("Grill Master");
  });

  it("renders onboarding reminder with pending actions", async () => {
    const html = await render(
      <OnboardingReminderEmail
        firstName="Waffle"
        daysSinceApproval={4}
        pendingItems={[
          {
            title: "Pay dues",
            description: "Submit your dues payment",
            actionUrl: "https://pay.example.com",
            actionLabel: "Pay now",
          },
        ]}
      />,
    );

    expect(html).toContain("Quick Reminder");
    expect(html).toContain("Pay dues");
    expect(html).toContain("Pay now");
  });

  it("renders payment reminder with amount and due date", async () => {
    const html = await render(
      <PaymentReminderEmail
        firstName="Waffle"
        amountOwed={321.5}
        dueDate="2026-06-30"
        paymentUrl="https://pay.example.com"
      />,
    );

    expect(html).toContain("Payment Reminder");
    expect(html).toContain("Amount Due: $<!-- -->321.50");
    expect(html).toContain("Due Date: <!-- -->2026-06-30");
  });

  it("renders shelter payer request with portal link", async () => {
    process.env.NEXT_PUBLIC_APP_URL = "https://wafflecamp.com";
    const html = await render(<ShelterPayerRequestEmail payerName="Alex" requesterName="Taylor" year={2026} />);

    expect(html).toContain("Someone wants to share your RV");
    expect(html).toContain("Taylor wants to join your RV");
    expect(html).toContain("https://wafflecamp.com/member/onboarding");
  });

  it("renders interviewer assignment template", async () => {
    const html = await render(
      <InterviewerAssignedEmail
        interviewerFirstName="Jamie"
        applicantName="Taylor Applicant"
        applicationUrl="https://wafflecamp.com/admin/applications/app-1"
      />,
    );

    expect(html).toContain("New Interview Assignment");
    expect(html).toContain("Taylor Applicant");
    expect(html).toContain("View Application");
  });

  it("renders chat group invitation default copy", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Crew"
        platform="whatsapp"
        description="Daily planning chat."
        inviteLink="https://chat.example.com/invite"
        invitedByName="Alex"
      />,
    );

    expect(html).toContain("You&#x27;re invited to join <!-- -->Camp Crew");
    expect(html).toContain("Join on <!-- -->WhatsApp");
    expect(html).toContain("Daily planning chat.");
  });

  it("renders interview cancellation variants", async () => {
    const candidateHtml = await render(
      <InterviewCancellationEmail
        candidateName="Taylor"
        wasAt={new Date("2026-06-02T17:00:00.000Z")}
        timezone="America/Los_Angeles"
        rebookUrl="https://book.example.com/new"
      />,
    );
    const interviewerHtml = await render(
      <InterviewCancellationEmail
        candidateName="Taylor"
        wasAt={new Date("2026-06-02T17:00:00.000Z")}
        timezone="America/Los_Angeles"
        isInterviewerCopy
      />,
    );

    expect(candidateHtml).toContain("Schedule New Interview");
    expect(candidateHtml).toContain("Taylor");
    expect(interviewerHtml).toContain("time slot is now free on your calendar");
  });

  it("renders interview confirmation for candidate and interviewer", async () => {
    const startsAt = new Date("2026-06-04T18:00:00.000Z");
    const candidateHtml = await render(
      <InterviewConfirmationEmail
        candidateName="Casey"
        interviewerName="Jordan"
        startsAt={startsAt}
        timezone="America/Los_Angeles"
        duration={30}
        meetLink="https://meet.google.com/abc-defg-hij"
      />,
    );
    const interviewerHtml = await render(
      <InterviewConfirmationEmail
        candidateName="Casey"
        interviewerName="Jordan"
        startsAt={startsAt}
        timezone="America/Los_Angeles"
        duration={30}
        isInterviewerCopy
      />,
    );

    expect(candidateHtml).toContain("Interview Confirmed");
    expect(candidateHtml).toContain("Join Video Call");
    expect(interviewerHtml).toContain("New Interview Scheduled");
    expect(interviewerHtml).toContain("America/Los_Angeles");
  });

  it("renders shift reminder and payment confirmation variants", async () => {
    const shiftHtml = await render(
      <ShiftReminderEmail
        firstName="Waffle"
        shiftType="Breakfast Shift"
        shiftDate="Friday"
        startTime="08:00"
        endTime="10:00"
        location="Kitchen"
      />,
    );
    const paidHtml = await render(
      <PaymentConfirmationEmail
        firstName="Waffle"
        amount={450}
        isFullyPaid
        portalUrl="https://wafflecamp.com/member"
      />,
    );
    const partialHtml = await render(
      <PaymentConfirmationEmail
        firstName="Waffle"
        amount={125}
        isFullyPaid={false}
        portalUrl="https://wafflecamp.com/member"
      />,
    );

    expect(shiftHtml).toContain("Shift Reminder");
    expect(shiftHtml).toContain("Kitchen");
    expect(paidHtml).toContain("You&#x27;re Officially a Waffle");
    expect(paidHtml).toContain("Go to Member Portal");
    expect(partialHtml).toContain("Payment Received");
    expect(partialHtml).toContain("View Payment Status");
  });

  it("renders new applicant notification default and CMS variants", async () => {
    const defaultHtml = await render(
      <NewApplicantNotificationEmail
        applicantName="Taylor Applicant"
        applicantEmail="taylor@example.com"
        applicationsUrl="https://wafflecamp.com/admin/applications"
      />,
    );

    const cmsHtml = await render(
      <NewApplicantNotificationEmail
        applicantName="Taylor Applicant"
        applicantEmail="taylor@example.com"
        applicationsUrl="https://wafflecamp.com/admin/applications"
        content={{
          subject: "New applicant",
          heading: "New Applicant: {{ applicantName }}",
          body: "",
          previewText: "Applicant preview",
          signOff: "Thanks, team",
          signOffName: "Waffles Bot",
          ctaText: "",
          ctaUrl: "",
        }}
      />,
    );

    expect(defaultHtml).toContain("New Application Received");
    expect(defaultHtml).toContain("Review Applications");
    expect(cmsHtml).toContain("New Applicant: {{ applicantName }}");
    expect(cmsHtml).toContain("Thanks, team<!-- --> Waffles Bot");
  });

  it("renders member change notification default and CMS variants", async () => {
    const defaultHtml = await render(
      <MemberChangeNotificationEmail
        memberName="Casey Camper"
        changeType="Logistics"
        changeDetails={["Updated transport mode", "Adjusted arrival date"]}
        profileUrl="https://wafflecamp.com/admin/members/casey"
      />,
    );

    const cmsHtml = await render(
      <MemberChangeNotificationEmail
        memberName="Casey Camper"
        changeType="Logistics"
        changeDetails={["Updated transport mode", "Adjusted arrival date"]}
        profileUrl="https://wafflecamp.com/admin/members/casey"
        content={{
          subject: "Member update",
          heading: "Changes from {{ memberName }}",
          body: "",
          previewText: "Change preview",
          signOff: "Please review",
          signOffName: "Ops",
          ctaText: "",
          ctaUrl: "",
        }}
      />,
    );

    expect(defaultHtml).toContain("Member Update: <!-- -->Logistics");
    expect(defaultHtml).toContain("Updated transport mode");
    expect(cmsHtml).toContain("Changes from {{ memberName }}");
    expect(cmsHtml).toContain("Please review<!-- --> Ops");
  });

  it("renders remaining operational templates", async () => {
    const applicationMessageHtml = await render(
      <ApplicationMessage applicantName="Taylor" subject="A note from camp" body={"Line one\nLine two"} />,
    );
    const applicationReceivedHtml = await render(<ApplicationReceivedEmail firstName="Taylor" />);
    const bulkImportHtml = await render(<BulkImportWelcomeEmail firstName="Taylor" />);
    const donationHtml = await render(<DonationThanksEmail firstName="Taylor" amount={1234.5} />);
    const interviewForwardHtml = await render(
      <InterviewReplyForwardEmail
        fromEmail="candidate@example.com"
        messageBody={"Thanks!\nI can make it."}
        subject=""
      />,
    );
    const kitchenHtml = await render(
      <KitchenBriefingEmail date="2026-08-28" briefingContent={"Prep batter\nStage toppings"} />,
    );
    const shelterJoinHtml = await render(
      <ShelterJoinRequestEmail
        ownerName="Owner"
        requesterName="Requester"
        shelterName="Dust Palace"
        confirmUrl="https://wafflecamp.com/member/shelter"
      />,
    );
    const ticketInviteHtml = await render(
      <TicketInviteEmail
        firstName="Taylor"
        ticketTitle="Base Dues 2026"
        signInUrl="https://wafflecamp.com/auth/magic"
      />,
    );

    expect(applicationMessageHtml).toContain("A note from camp");
    expect(applicationMessageHtml).toContain("Line one");
    expect(applicationReceivedHtml).toContain("We received your application");
    expect(bulkImportHtml).toContain("Welcome to the New Waffles &amp; House Portal");
    expect(donationHtml).toContain("$1,234.50");
    expect(interviewForwardHtml).toContain("Interview Reply Received");
    expect(kitchenHtml).toContain("Kitchen Prep Briefing");
    expect(shelterJoinHtml).toContain("Shelter Join Request");
    expect(ticketInviteHtml).toContain("Your Ticket Is Ready");
  });

  it("renders CMS and alternate variants for document, travel, kitchen, and shift templates", async () => {
    const documentOverdueHtml = await render(
      <DocumentReminderEmail
        firstName="Taylor"
        documentName="Camp Agreement"
        deadline="2026-07-01"
        signUrl="https://wafflecamp.com/member/documents"
        reminderType="overdue"
      />,
    );
    const documentCmsHtml = await render(
      <DocumentReminderEmail
        firstName="Taylor"
        documentName="Camp Agreement"
        deadline="2026-07-01"
        signUrl="https://wafflecamp.com/member/documents"
        reminderType="3day"
        content={{
          subject: "Document needed",
          previewText: "",
          heading: "Please sign {{ documentName }}",
          body: "Hi {{firstName}}, sign by {{deadline}}.",
          ctaText: "Review",
          ctaUrl: "{{signUrl}}",
          signOff: "Thanks",
          signOffName: "Ops",
        }}
      />,
    );
    const travelArrivalHtml = await render(
      <TravelDateNudgeEmail
        firstName="Taylor"
        profileUrl="https://wafflecamp.com/member/profile"
        missingArrival
        missingDeparture={false}
      />,
    );
    const travelDepartureHtml = await render(
      <TravelDateNudgeEmail
        firstName="Taylor"
        profileUrl="https://wafflecamp.com/member/profile"
        missingArrival={false}
        missingDeparture
      />,
    );
    const kitchenCmsHtml = await render(
      <KitchenBriefingEmail
        date="2026-08-28"
        briefingContent="Prep waffles"
        content={{
          subject: "Kitchen {{date}}",
          previewText: "",
          heading: "Kitchen {{date}}",
          body: "",
          signOff: "Check burners",
          signOffName: "Kitchen Lead",
          ctaText: "",
          ctaUrl: "",
        }}
      />,
    );
    const shiftCmsHtml = await render(
      <ShiftAssignmentNotificationEmail
        firstName="Taylor"
        shifts={[
          { shiftType: "Kitchen", shiftDate: "Friday", startTime: "08:00", endTime: "10:00", role: "volunteer" },
          { shiftType: "Power", shiftDate: "Saturday", startTime: "11:00", endTime: "12:00", role: "lead" },
        ]}
        portalUrl="https://wafflecamp.com/member/shifts"
        content={{
          subject: "Shift update",
          previewText: "",
          heading: "Hi {{firstName}}",
          body: "",
          ctaText: "See shifts",
          ctaUrl: "{{portalUrl}}",
          signOff: "Thank you",
          signOffName: "Ops",
        }}
      />,
    );
    const paymentCmsHtml = await render(
      <PaymentReminderEmail
        firstName="Taylor"
        amountOwed={10}
        dueDate="2026-07-01"
        paymentUrl="https://pay.example.com"
        content={{
          subject: "Pay {{amountOwed}}",
          previewText: "",
          heading: "Pay dues",
          body: "Hi {{firstName}}",
          ctaText: "",
          ctaUrl: "",
          signOff: "",
          signOffName: "",
        }}
      />,
    );

    expect(documentOverdueHtml).toContain("now overdue");
    expect(documentCmsHtml).toContain("Please sign {{ documentName }}");
    expect(documentCmsHtml).toContain("Review");
    expect(travelArrivalHtml).toContain("arrival date");
    expect(travelDepartureHtml).toContain("departure date");
    expect(kitchenCmsHtml).toContain("Kitchen 2026-08-28");
    expect(kitchenCmsHtml).toContain("Check burners<!-- --> Kitchen Lead");
    expect(shiftCmsHtml).toContain("Hi Taylor");
    expect(shiftCmsHtml).toContain("Lead");
    expect(paymentCmsHtml).toContain("Pay dues");
    expect(paymentCmsHtml).not.toContain("Pay Now");
  });
});
