import type { ReactNode } from 'react';

interface LinearGradientProps {
  children?: ReactNode;
}

export function LinearGradient({ children }: LinearGradientProps) {
  return <div>{children}</div>;
}
