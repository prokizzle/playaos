import type { ComponentType, ElementType, ReactNode } from "react";

export interface SidebarNavItem {
  href: string;
  label: string;
  icon?: ComponentType<{ className?: string }>;
  requiredRoles?: string[];
  exact?: boolean;
  external?: boolean;
}

export interface SidebarNavSection {
  title?: string;
  titleIcon?: ComponentType<{ className?: string }>;
  items: SidebarNavItem[];
  separated?: boolean;
}

export interface SidebarNavProps {
  sections: SidebarNavSection[];
  currentPath: string;
  canAccess?: (item: SidebarNavItem) => boolean;
  userRoles?: string[];
  isSuperuser?: boolean;
  linkComponent?: ElementType;
  onNavigate?: () => void;
  accordion?: boolean;
  header?: ReactNode;
}
