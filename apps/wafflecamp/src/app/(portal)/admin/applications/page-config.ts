export const STATUS_CONFIG = [
  { value: "draft", label: "Application Started", color: "neutral" },
  { value: "pending", label: "Application Submitted", color: "warning" },
  { value: "invite_sent", label: "Interview Invite Sent", color: "info" },
  { value: "interview_scheduled", label: "Interview Scheduled", color: "primary" },
  { value: "interviewed", label: "Interviewed", color: "secondary" },
  { value: "approved", label: "Approved", color: "success" },
  { value: "waitlisted", label: "Waitlisted", color: "neutral" },
  { value: "rejected", label: "Rejected", color: "error" },
] as const;
