import type { ReactNode } from "react";

import { Callout } from "fumadocs-ui/components/callout";
import defaultMdxComponents from "fumadocs-ui/mdx";
import type { MDXComponents } from "mdx/types";

import { OpenAPIPage } from "@/components/api-page";

function Warning({ children }: { children: ReactNode }) {
  return <Callout type="warning">{children}</Callout>;
}

function Info({ children }: { children: ReactNode }) {
  return <Callout type="info">{children}</Callout>;
}

export function getMDXComponents(components?: MDXComponents) {
  return {
    ...defaultMdxComponents,
    OpenAPIPage,
    Warning,
    Info,
    ...components,
  } satisfies MDXComponents;
}

export const useMDXComponents = getMDXComponents;

declare global {
  type MDXProvidedComponents = ReturnType<typeof getMDXComponents>;
}
