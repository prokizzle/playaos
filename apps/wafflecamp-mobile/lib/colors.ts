/**
 * Brand color constants extracted from the old RNUI theme.
 * Used by legacy component files that haven't been fully migrated to Paper.
 * New screens should use `useTheme()` from react-native-paper instead.
 */
export const brandColors = {
  /** Claude Design handoff — chunky shell surface (light mode member tabs). */
  memberShellBackgroundLight: '#f7f4ec',
  ink: '#0b0b0b',
  countdownYellow: '#facc15',
  wafflePrimary: 'rgb(242, 166, 38)',
  wafflePrimaryVariant: 'rgb(217, 140, 20)',
  wafflePrimaryText: 'rgb(153, 99, 0)',
  waffleOnPrimary: 'rgb(59, 37, 16)',
  waffleSecondary: 'rgb(140, 89, 51)',
  waffleSecondaryVariant: 'rgb(107, 68, 39)',
  waffleOnSecondary: '#fff',
  waffleSuccess: 'rgb(34, 197, 94)',
  waffleWarning: 'rgb(249, 115, 22)',
  waffleError: 'rgb(239, 68, 68)',
  waffleInfo: 'rgb(59, 130, 246)',
  waffleApproved: 'rgb(34, 197, 94)',
  wafflePending: 'rgb(249, 115, 22)',
  waffleRejected: 'rgb(239, 68, 68)',
  waffleWaitlisted: 'rgb(168, 85, 247)',
} as const;
