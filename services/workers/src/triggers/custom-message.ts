import { organizations } from "@playa-os/db/schema";
import type { CustomMessageTriggerEvent } from "aws-lambda";
import { eq } from "drizzle-orm";

import { getDb } from "../lib/db";

/**
 * Cognito Custom Message Trigger
 *
 * Called when Cognito sends verification, forgot-password, or MFA emails.
 * Used to brand the email templates per-org (logo, colors, name).
 *
 * Trigger sources:
 * - CustomMessage_SignUp: Email verification during signup
 * - CustomMessage_AdminCreateUser: Temp password for admin-created users
 * - CustomMessage_ResendCode: Resend verification code
 * - CustomMessage_ForgotPassword: Password reset code
 * - CustomMessage_UpdateUserAttribute: Verify updated email
 * - CustomMessage_VerifyUserAttribute: Verify new email/phone
 * - CustomMessage_Authentication: MFA code
 *
 * IMPORTANT: Never throw from this handler. Throwing would prevent the email
 * from being sent. Fall back to default branding on error.
 */

interface OrgBranding {
  logoUrl?: string;
  primaryColor?: string;
  orgName?: string;
}

export const handler = async (event: CustomMessageTriggerEvent): Promise<CustomMessageTriggerEvent> => {
  try {
    const orgId = event.request.clientMetadata?.orgId;
    const codeParameter = event.request.codeParameter; // e.g., "{####}" or "{##Verify Email##}"
    const userName = event.request.userAttributes.given_name ?? event.userName;

    // Fetch org branding if orgId is provided
    let branding: OrgBranding = {
      orgName: "PlayaOS",
      primaryColor: "#4F46E5",
    };

    if (orgId) {
      branding = await fetchOrgBranding(orgId);
    }

    switch (event.triggerSource) {
      case "CustomMessage_SignUp":
      case "CustomMessage_ResendCode":
        event.response.emailSubject = `Verify your email — ${branding.orgName}`;
        event.response.emailMessage = buildVerificationEmail(branding, userName, codeParameter);
        break;

      case "CustomMessage_ForgotPassword":
        event.response.emailSubject = `Reset your password — ${branding.orgName}`;
        event.response.emailMessage = buildForgotPasswordEmail(branding, userName, codeParameter);
        break;

      case "CustomMessage_AdminCreateUser":
        event.response.emailSubject = `You've been invited — ${branding.orgName}`;
        event.response.emailMessage = buildAdminInviteEmail(
          branding,
          userName,
          codeParameter,
          event.request.usernameParameter ?? event.userName,
        );
        break;

      case "CustomMessage_Authentication":
        event.response.emailSubject = `Your sign-in code — ${branding.orgName}`;
        event.response.emailMessage = buildMfaEmail(branding, userName, codeParameter);
        break;

      default:
        // For unhandled trigger sources, use a generic branded template
        event.response.emailSubject = `${branding.orgName} — Action Required`;
        event.response.emailMessage = buildGenericEmail(branding, userName, codeParameter);
        break;
    }

    return event;
  } catch (_error) {
    return event;
  }
};

async function fetchOrgBranding(orgId: string): Promise<OrgBranding> {
  try {
    const db = getDb();

    const org = await db
      .select({
        name: organizations.name,
        logoUrl: organizations.logoUrl,
        settings: organizations.settings,
      })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1)
      .then((rows) => rows[0]);

    if (!org) {
      return { orgName: "PlayaOS", primaryColor: "#4F46E5" };
    }

    const settings = (org.settings ?? {}) as { primaryColor?: string };

    return {
      orgName: org.name,
      logoUrl: org.logoUrl ?? undefined,
      primaryColor: settings.primaryColor ?? "#4F46E5",
    };
  } catch (_error) {
    return { orgName: "PlayaOS", primaryColor: "#4F46E5" };
  }
}

// --- Email template builders ---

function emailWrapper(branding: OrgBranding, content: string): string {
  const logo = branding.logoUrl
    ? `<img src="${branding.logoUrl}" alt="${branding.orgName}" style="max-height: 48px; margin-bottom: 16px;" />`
    : `<h2 style="color: ${branding.primaryColor}; margin: 0 0 16px 0;">${branding.orgName}</h2>`;

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 600px; margin: 0 auto; padding: 32px 24px;">
      ${logo}
      ${content}
      <hr style="border: none; border-top: 1px solid #e5e5e5; margin: 32px 0 16px 0;" />
      <p style="color: #999; font-size: 12px;">
        Sent by PlayaOS on behalf of ${branding.orgName}
      </p>
    </div>
  `;
}

function buildVerificationEmail(branding: OrgBranding, userName: string, codeParameter: string): string {
  return emailWrapper(
    branding,
    `
    <p style="color: #333; font-size: 16px;">Hi ${userName},</p>
    <p style="color: #333; font-size: 16px;">Your verification code is:</p>
    <div style="background: #f5f5f5; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
      <span style="font-size: 32px; font-weight: bold; letter-spacing: 4px; color: ${branding.primaryColor};">${codeParameter}</span>
    </div>
    <p style="color: #666; font-size: 14px;">This code expires in 24 hours. If you didn't create an account, you can safely ignore this email.</p>
  `,
  );
}

function buildForgotPasswordEmail(branding: OrgBranding, userName: string, codeParameter: string): string {
  return emailWrapper(
    branding,
    `
    <p style="color: #333; font-size: 16px;">Hi ${userName},</p>
    <p style="color: #333; font-size: 16px;">We received a request to reset your password. Your reset code is:</p>
    <div style="background: #f5f5f5; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
      <span style="font-size: 32px; font-weight: bold; letter-spacing: 4px; color: ${branding.primaryColor};">${codeParameter}</span>
    </div>
    <p style="color: #666; font-size: 14px;">This code expires in 1 hour. If you didn't request a password reset, you can safely ignore this email.</p>
  `,
  );
}

function buildAdminInviteEmail(
  branding: OrgBranding,
  userName: string,
  codeParameter: string,
  usernameParameter: string,
): string {
  return emailWrapper(
    branding,
    `
    <p style="color: #333; font-size: 16px;">Hi ${userName},</p>
    <p style="color: #333; font-size: 16px;">You've been invited to join <strong>${branding.orgName}</strong>.</p>
    <p style="color: #333; font-size: 16px;">Your username is: <strong>${usernameParameter}</strong></p>
    <p style="color: #333; font-size: 16px;">Your temporary password is:</p>
    <div style="background: #f5f5f5; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
      <span style="font-size: 20px; font-weight: bold; color: ${branding.primaryColor};">${codeParameter}</span>
    </div>
    <p style="color: #666; font-size: 14px;">You'll be asked to set a new password when you first sign in.</p>
  `,
  );
}

function buildMfaEmail(branding: OrgBranding, userName: string, codeParameter: string): string {
  return emailWrapper(
    branding,
    `
    <p style="color: #333; font-size: 16px;">Hi ${userName},</p>
    <p style="color: #333; font-size: 16px;">Your sign-in verification code is:</p>
    <div style="background: #f5f5f5; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
      <span style="font-size: 32px; font-weight: bold; letter-spacing: 4px; color: ${branding.primaryColor};">${codeParameter}</span>
    </div>
    <p style="color: #666; font-size: 14px;">This code expires in 3 minutes. If you didn't try to sign in, please secure your account immediately.</p>
  `,
  );
}

function buildGenericEmail(branding: OrgBranding, userName: string, codeParameter: string): string {
  return emailWrapper(
    branding,
    `
    <p style="color: #333; font-size: 16px;">Hi ${userName},</p>
    <p style="color: #333; font-size: 16px;">Your code is:</p>
    <div style="background: #f5f5f5; border-radius: 8px; padding: 16px; text-align: center; margin: 24px 0;">
      <span style="font-size: 32px; font-weight: bold; letter-spacing: 4px; color: ${branding.primaryColor};">${codeParameter}</span>
    </div>
  `,
  );
}
