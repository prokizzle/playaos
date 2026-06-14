const TEMPLATE_VARIABLES: Record<string, string[]> = {
  member_approved: ["member_name", "camp_name", "portal_url"],
  payment_received: ["member_name", "camp_name", "amount", "payment_date"],
  shift_reminder: ["member_name", "shift_name", "shift_date", "shift_time"],
  document_ready: ["member_name", "document_name", "sign_url"],
};

export function getEmailTemplateVariables(templateKey: string): string[] {
  const variables = TEMPLATE_VARIABLES[templateKey];
  return variables ? [...variables] : [];
}
