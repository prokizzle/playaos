// JSX typing for the PlayaOS embed web components this site renders.
import type { DetailedHTMLProps, HTMLAttributes } from "react";

type PlayaosElementProps = DetailedHTMLProps<HTMLAttributes<HTMLElement>, HTMLElement> & { "camp-key": string };

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "playaos-apply": PlayaosElementProps;
    }
  }
}
