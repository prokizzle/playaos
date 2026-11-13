// Re-exports from ui-default that need no brand overrides.
// Block-canvas primitives (Canvas / Editable / EditModeProvider / block-registry,
// PLA-439, ADR-009) are headless behavior — no brand overrides needed.
export type {
  AdminShellLayoutProps,
  Block,
  BlockDef,
  BlockFromRegistry,
  BlockPatch,
  BlockRegistry,
  CanvasProps,
  DataTableColumnHeaderProps,
  DataTablePaginationProps,
  DataTableViewOptionsProps,
  EditableProps,
  EditableRowActions,
  EditableRowDisplayState,
  EditableRowEditState,
  EditableRowProps,
  EditMode,
  EditModeContextValue,
  EditModeProviderProps,
  MemberShellLayoutProps,
  NavItem,
  Path,
  SidebarNavItem,
  SidebarNavProps,
  SidebarNavSection,
} from "@playaos/ui-default";
export {
  type AdminActivityEntry,
  AdminActivityFeed,
  type AdminActivityFeedProps,
  AdminShellLayout,
  Canvas,
  closeMobileDrawer,
  DashboardChecklist,
  type DashboardChecklistItem,
  type DashboardChecklistProps,
  type DashboardChecklistSection,
  DataTableColumnHeader,
  DataTablePagination,
  DataTableViewOptions,
  DraggableRow,
  defineBlock,
  defineRegistry,
  Editable,
  EditableRow,
  EditModeProvider,
  fieldMessageId,
  type MemberDuesPaymentStatus,
  MemberDuesSummary,
  type MemberDuesSummaryData,
  type MemberDuesSummaryProps,
  MemberShellLayout,
  MemberShiftOpportunityCard,
  type MemberShiftOpportunityCardProps,
  MemberShiftSchedule,
  type MemberShiftScheduleCopy,
  type MemberShiftScheduleProps,
  SidebarNav,
  useEditMode,
} from "@playaos/ui-default";
export type {
  OnboardingAppearance,
  OnboardingErrorContext,
  RequiredProfileFields,
  ShelterWizardActions,
} from "@playaos/ui-default/onboarding";
export {
  AccountGate,
  AttendanceGate,
  DocumentSigningGate,
  MemberDocumentHub,
  type MemberDocumentHubActions,
  type MemberDocumentHubProps,
  OnboardingGateContext,
  ProfileGate,
  ShelterWizard,
  SignedDocumentCopies,
  type SignedDocumentCopiesProps,
  type SignedDocumentCopy,
} from "@playaos/ui-default/onboarding";
// Interactive profile workflows retain the neutral package's client boundary.
export {
  MemberAvatarEditor,
  type MemberAvatarEditorProps,
  MemberPhotoUpload,
  type MemberPhotoUploadProps,
  MemberPreferences,
  type MemberPreferencesCopy,
  type MemberPreferencesPatch,
  type MemberPreferencesProps,
  MemberProfileEditor,
  type MemberProfileEditorProps,
  type ProfileEditorOptions,
  type ProfileEditorSection,
  type ProfileEventDateRange,
  type ProfileReferrer,
  type ProfileTravelWindow,
} from "@playaos/ui-default/profile";
export { MemberShiftSignup, type MemberShiftSignupCopy, type MemberShiftSignupProps } from "@playaos/ui-default/shifts";

export type { AuditTimelineProps, EmailLogEntry, WebhookLogEntry } from "./admin/audit-timeline.js";
export { AuditTimeline } from "./admin/audit-timeline.js";
// PlayaOS brand-themed components
export type { AlertTileProps } from "./alert-tile.js";
export { AlertTile } from "./alert-tile.js";
export type { BadgeProps, BadgeSize, BadgeTone } from "./badge.js";
export { Badge } from "./badge.js";
// Block-canvas blocks (PLA-440). Each block ships its render component
// + Zod schema + defaults. The default `marketingRegistry` aggregates
// all three for the marketing page pilot (PLA-441).
export type { CTABlockProps } from "./blocks/cta-block.js";
export { ctaBlock, ctaBlockDefaults, ctaBlockSchema } from "./blocks/cta-block.js";
export type { FeatureGridBlockProps } from "./blocks/feature-grid-block.js";
export {
  featureGridBlock,
  featureGridBlockDefaults,
  featureGridBlockSchema,
} from "./blocks/feature-grid-block.js";
export type { HeroBlockProps } from "./blocks/hero-block.js";
export { heroBlock, heroBlockDefaults, heroBlockSchema } from "./blocks/hero-block.js";
export type { MarketingBlock } from "./blocks/registry.js";
export { marketingRegistry } from "./blocks/registry.js";
export type { ButtonProps, ButtonSize, ButtonVariant } from "./button.js";
export { Button } from "./button.js";
export type { CardProps } from "./card.js";
export { Card } from "./card.js";
export type { CheckboxProps, CheckboxSize, CheckboxVariant } from "./checkbox.js";
export { Checkbox } from "./checkbox.js";
export type { DataTableProps } from "./data-table.js";
export { DataTable } from "./data-table.js";
export type { DirectoryProfileCardProps } from "./directory-profile-card.js";
export { DirectoryProfileCard } from "./directory-profile-card.js";
export type { FieldProps } from "./field.js";
export { Field } from "./field.js";
export type { InputProps, InputSize } from "./input.js";
export { Input } from "./input.js";
export type {
  InterviewSchedulerClassNames,
  InterviewSchedulerExistingBooking,
  InterviewSchedulerInterviewer,
  InterviewSchedulerProps,
  InterviewSchedulerResult,
  InterviewSchedulerScheduleInput,
} from "./interview-scheduler.js";
export { InterviewScheduler } from "./interview-scheduler.js";
// Utilities. Exporting `cn` here gives app-level shims a shared source for
// class-name merging while package-internal helpers can stay local.
export { cn } from "./lib/cn.js";
export {
  MemberDashboard,
  type MemberDashboardCopy,
  type MemberDashboardProps,
  type MemberDashboardView,
  MemberProfileSummary,
  type MemberProfileSummaryProps,
} from "./member-dashboard.js";
export { MemberOnboarding, type MemberOnboardingActions, type MemberOnboardingProps } from "./member-onboarding.js";
export {
  buttonPress,
  cardHover,
  scaleIn,
  slideUp,
  staggerContainer,
  staggerItem,
} from "./motion/variants.js";
export type { PageHeaderProps } from "./page-header.js";
export { PageHeader } from "./page-header.js";
export type { PlanBadgeProps } from "./plan-badge.js";
export { PlanBadge } from "./plan-badge.js";
export type { PlanLimitAlertProps } from "./plan-limit-alert.js";
export { PlanLimitAlert } from "./plan-limit-alert.js";
export type { SelectProps, SelectSize } from "./select.js";
export { Select } from "./select.js";
export type { StatCardProps } from "./stat-card.js";
export { StatCard } from "./stat-card.js";
export type { StepIndicatorProps } from "./step-indicator.js";
export { StepIndicator } from "./step-indicator.js";
export type { TextareaProps, TextareaSize } from "./textarea.js";
export { Textarea } from "./textarea.js";
