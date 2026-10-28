import { createContext, type ReactNode, useContext } from 'react';

export interface MemberShellNav {
  /** Select Plan tab in-place (no extra stack entry). */
  goToPlanTab: () => void;
}

const MemberShellNavContext = createContext<MemberShellNav | null>(null);

export function MemberShellNavProvider({
  value,
  children,
}: {
  value: MemberShellNav;
  children: ReactNode;
}) {
  return <MemberShellNavContext.Provider value={value}>{children}</MemberShellNavContext.Provider>;
}

export function useMemberShellNav(): MemberShellNav | null {
  return useContext(MemberShellNavContext);
}
