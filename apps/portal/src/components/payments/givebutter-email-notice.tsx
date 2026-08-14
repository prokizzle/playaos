interface GivebutterEmailNoticeProps {
  email: string | null;
}

/**
 * Payments match to a profile by email (PLA-1055). When the Givebutter checkout
 * email doesn't match the member's account, the payment can land on the wrong
 * account. This tells them exactly what to type. Presentational — the caller
 * resolves the email to show.
 */
export function GivebutterEmailNotice({ email }: GivebutterEmailNoticeProps) {
  if (!email) return null;

  return (
    <p className="mb-2 text-base-content/60 text-sm">
      Use <span className="font-medium">{email}</span> at checkout so your payment matches your account.
    </p>
  );
}
