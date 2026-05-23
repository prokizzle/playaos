import { getCampBranding } from "@playa-os/portal-data/config/camp";
import { Link, Section, Text } from "@react-email/components";

import type { EmailBaseContent, EmailTemplateContent } from "@/lib/email/email-content";
import { interpolateVariables } from "@/lib/email/email-content";
import { renderEmailBody } from "@/lib/email/render-email-body";

import { BaseTemplate, styles } from "./base-template";

interface ShiftInfo {
  shiftType: string;
  shiftDate: string;
  startTime: string;
  endTime: string;
  role?: string;
}

interface ShiftAssignmentNotificationProps {
  firstName: string;
  shifts: ShiftInfo[];
  portalUrl?: string;
  /** CMS content for surrounding copy (intro, policy, sign-off); shift table stays code-driven */
  content?: EmailTemplateContent | null;
  baseContent?: EmailBaseContent | null;
}

/**
 * Email template for notifying members of their shift assignments.
 * Per NotebookLM: Publish/Notify button sends this to all assigned members.
 */
export function ShiftAssignmentNotificationEmail({
  firstName,
  shifts,
  portalUrl = `${getCampBranding().appUrl}/member/shifts`,
  content,
  baseContent,
}: ShiftAssignmentNotificationProps) {
  const vars = { firstName, portalUrl: portalUrl ?? `${getCampBranding().appUrl}/member/shifts` };

  if (content) {
    return (
      <BaseTemplate
        preview={interpolateVariables(content.previewText || content.subject, vars)}
        baseContent={baseContent}
      >
        <Text style={styles.heading}>{interpolateVariables(content.heading, vars)}</Text>
        {content.body ? renderEmailBody(content.body, vars) : <Text style={styles.paragraph}>Hi {firstName},</Text>}

        {shifts.map((shift) => (
          <Section key={`${shift.shiftDate}-${shift.startTime}-${shift.shiftType}`} style={styles.highlight}>
            <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>
              {shift.shiftType}
              {shift.role && shift.role !== "volunteer" && (
                <span style={{ fontWeight: "normal", marginLeft: "8px" }}>({formatRole(shift.role)})</span>
              )}
            </Text>
            <Text style={{ ...styles.paragraph, margin: "8px 0 0" }}>📅 {shift.shiftDate}</Text>
            <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>
              ⏰ {shift.startTime} - {shift.endTime}
            </Text>
          </Section>
        ))}

        {content.signOff && (
          <Text style={styles.paragraph}>
            {interpolateVariables(content.signOff, vars)}
            {content.signOffName ? ` ${content.signOffName}` : ""}
          </Text>
        )}
        {content.ctaText && content.ctaUrl && (
          <Link href={interpolateVariables(content.ctaUrl, vars)} style={styles.button}>
            {interpolateVariables(content.ctaText, vars)}
          </Link>
        )}
      </BaseTemplate>
    );
  }

  return (
    <BaseTemplate
      preview={`Your ${shifts.length} shift assignment${shifts.length > 1 ? "s" : ""} for Burning Man`}
      baseContent={baseContent}
    >
      <Text style={styles.heading}>Your Shift Assignments</Text>

      <Text style={styles.paragraph}>Hi {firstName},</Text>

      <Text style={styles.paragraph}>
        The shift schedule has been published! Here are your confirmed shift assignments:
      </Text>

      {shifts.map((shift) => (
        <Section key={`${shift.shiftDate}-${shift.startTime}-${shift.shiftType}`} style={styles.highlight}>
          <Text style={{ ...styles.paragraph, margin: 0, fontWeight: "bold" }}>
            {shift.shiftType}
            {shift.role && shift.role !== "volunteer" && (
              <span style={{ fontWeight: "normal", marginLeft: "8px" }}>({formatRole(shift.role)})</span>
            )}
          </Text>
          <Text style={{ ...styles.paragraph, margin: "8px 0 0" }}>📅 {shift.shiftDate}</Text>
          <Text style={{ ...styles.paragraph, margin: "4px 0 0" }}>
            ⏰ {shift.startTime} - {shift.endTime}
          </Text>
        </Section>
      ))}

      <Text style={styles.paragraph}>
        Please arrive 5 minutes EARLY for each shift. If you have any questions or conflicts, let your camp leads know
        ASAP! We do NOT allow folks to swap shifts with one another, nor ask for shift changes unless there are serious
        scheduling conflicts or religious reasons behind not being able to work certain days/times.
      </Text>

      <Text style={{ ...styles.paragraph, fontWeight: "bold" }}>
        If you do not show up to your shift, or are late, you risk not being allowed to camp with us again.
      </Text>

      <Link href={portalUrl} style={styles.button}>
        View Your Shifts
      </Link>

      <Text style={styles.paragraph}>Thank you for volunteering! 🧇</Text>
    </BaseTemplate>
  );
}

function formatRole(role: string): string {
  switch (role) {
    case "lead":
      return "Lead";
    case "grill_master":
      return "Grill Master";
    case "batter_maker":
      return "Batter Maker";
    case "fluffer":
      return "Fluffer";
    case "water":
      return "Water";
    case "pump_trucks":
      return "Pump Trucks";
    case "placement":
      return "Placement";
    case "power_hookup":
      return "Power Hookup";
    case "burn_barrel":
      return "Burn Barrel";
    case "compost_recycling":
      return "Compost/Recycling";
    default:
      return role;
  }
}
