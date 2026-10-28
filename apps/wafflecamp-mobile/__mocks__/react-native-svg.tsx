import type { ReactNode } from 'react';
import { View } from 'react-native';

// Minimal test double for react-native-svg. The real package ships native code
// that vitest/jsdom can't transform. Container elements render their children so
// any text labels still appear; leaf shapes render nothing.
type AnyProps = { children?: ReactNode } & Record<string, unknown>;

const Container = ({ children }: AnyProps) => <View>{children}</View>;
const Leaf = () => null;

export const Svg = Container;
export const G = Container;
export const Text = Container;
export const TSpan = Container;
export const Circle = Leaf;
export const Line = Leaf;
export const Path = Leaf;
export const Rect = Leaf;
export const Polygon = Leaf;
export const Polyline = Leaf;
export const Ellipse = Leaf;
export const Defs = Container;
export const LinearGradient = Container;
export const RadialGradient = Container;
export const Stop = Leaf;

export default Svg;
