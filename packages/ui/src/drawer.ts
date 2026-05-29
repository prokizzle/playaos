/**
 * Close the mobile sidebar drawer after a nav click. `AdminShellLayout` /
 * `MemberShellLayout` render a single DaisyUI drawer-toggle checkbox whose id is
 * generated via `useId()` and isn't exposed to the nav slot, so consumers can't
 * target it by id — uncheck the one `input.drawer-toggle` instead. No-op on
 * desktop (`md:drawer-open`) where the checkbox doesn't control visibility, and a
 * safe no-op during SSR. Wire into `SidebarNav`'s `onNavigate`.
 */
export function closeMobileDrawer(): void {
  if (typeof document === "undefined") return;
  const toggle = document.querySelector<HTMLInputElement>("input.drawer-toggle");
  if (toggle) toggle.checked = false;
}
