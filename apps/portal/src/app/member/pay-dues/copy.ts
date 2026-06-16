import { DUES_INFO, GIVEBUTTER_CHECKOUT_HELP } from "@/lib/content";

/** Static copy for the pay-dues page. Runtime-interpolated strings (page
 *  subtitle with `year`, the minAmount-based assistance text) stay where they
 *  are rendered. */

export const pageTitle = "Pay Camp Dues";

export const scholarshipBannerTitle = "Scholarship Applied!";
// biome-ignore lint/suspicious/noTemplateCurlyInString: {{amount}} is a display template placeholder, not JS
export const scholarshipBannerBodyHtml = "You have a ${{amount}} scholarship. Use the promo code below at checkout.";

export const duesCoverTitle = "What Your Dues Cover";
export const duesCoverIntroHtml = "Your contribution makes camp possible. Here's what we provide:";

export const paidMessagePrefix = "Your camp dues are paid";
export const paidMessageSuffix = ". Thank you!";

export const nonprofitNoteHtml = DUES_INFO.nonprofitNote;

export const financialAssistanceTitle = "Need Financial Assistance?";

export const rvTitle = "Have an RV?";
export const rvBodyHtml =
  'RV placement fees are now paid separately. <a href="/member/pay-rv-fees">Pay your RV placement fee &rarr;</a>';

export const partnerTitle = "Paying for Your Partner?";
export const partnerBodyHtml =
  "Select 2 tickets in the checkout form below. Givebutter will show contact info for both Ticket #1 and Ticket #2 — make sure your partner's email matches the one they use in the portal so their dues are marked as paid.";

export const checkoutHelpTitle = GIVEBUTTER_CHECKOUT_HELP.title;
export const checkoutHelpStepsHtml = `<ol>${GIVEBUTTER_CHECKOUT_HELP.steps.map((s) => `<li>${s}</li>`).join("")}</ol>`;
export const checkoutHelpScholarshipReminderHtml = GIVEBUTTER_CHECKOUT_HELP.scholarshipReminder;

export const chooseTierTitle = "Choose Your Tier";
export const chooseTierIntroHtml =
  "Dues are sliding scale — pay what you honestly can. If everyone does, it evens out to cover our costs.";
export const completePaymentTitle = "Complete Payment";
