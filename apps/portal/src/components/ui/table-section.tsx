import type { ComponentProps, ReactNode } from "react";

import { CardSection } from "@playa-os/portal-ui/ui/card-section";

type TableSectionProps = Pick<ComponentProps<typeof CardSection>, "title" | "subtitle" | "actions" | "className"> & {
  children: ReactNode;
};

export function TableSection({ title, subtitle, actions, children, className }: TableSectionProps) {
  return (
    <CardSection title={title} subtitle={subtitle} actions={actions} className={className} noPadding>
      <div className="overflow-x-auto">{children}</div>
    </CardSection>
  );
}
