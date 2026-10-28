// Fallback for using MaterialIcons on Android and web.

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { SymbolWeight } from 'expo-symbols';
import { ComponentProps } from 'react';
import { OpaqueColorValue, type StyleProp, type TextStyle } from 'react-native';

type IconMapping = Record<string, ComponentProps<typeof MaterialIcons>['name']>;
export type IconSymbolName = keyof typeof MAPPING;

/**
 * Add your SF Symbols to Material Icons mappings here.
 * - see Material Icons in the [Icons Directory](https://icons.expo.fyi).
 * - see SF Symbols in the [SF Symbols](https://developer.apple.com/sf-symbols/) app.
 */
const MAPPING = {
  'house.fill': 'home',
  'paperplane.fill': 'send',
  'person.2.fill': 'people',
  calendar: 'event',
  'doc.text.fill': 'description',
  'creditcard.fill': 'credit-card',
  'chevron.left.forwardslash.chevron.right': 'code',
  'chevron.right': 'chevron-right',
  'chart.bar.fill': 'bar-chart',
  'archivebox.fill': 'archive',
  'list.bullet.clipboard': 'assignment',
  checklist: 'checklist',
  checkmark: 'check',
  circle: 'radio-button-unchecked',
  'checkmark.circle.fill': 'check-circle',
  'person.fill': 'person',
  'person.crop.circle': 'account-circle',
  'heart.fill': 'favorite',
  'fork.knife': 'restaurant',
  bicycle: 'pedal-bike',
  'car.fill': 'directions-car',
  'camera.fill': 'photo-camera',
  link: 'link',
  globe: 'language',
  'exclamationmark.triangle.fill': 'warning',
  'gearshape.fill': 'settings',
  'star.fill': 'star',
  'shield.fill': 'shield',
  'mappin.and.ellipse': 'place',
  'tshirt.fill': 'dry-cleaning',
  'hand.raised.fill': 'pan-tool',
  'phone.fill': 'phone',
  'info.circle.fill': 'info',
  'bolt.fill': 'bolt',
  'toilet.fill': 'wc',
  'shower.fill': 'shower',
  'drop.fill': 'water-drop',
  'tent.fill': 'festival',
  'umbrella.fill': 'beach-access',
  'sun.max.fill': 'wb-sunny',
  'gift.fill': 'card-giftcard',
  'refrigerator.fill': 'kitchen',
  'shippingbox.fill': 'inventory-2',
  'hammer.fill': 'construction',
} as IconMapping;

/**
 * An icon component that uses native SF Symbols on iOS, and Material Icons on Android and web.
 * This ensures a consistent look across platforms, and optimal resource usage.
 * Icon `name`s are based on SF Symbols and require manual mapping to Material Icons.
 */
export function IconSymbol({
  name,
  size = 24,
  color,
  style,
}: {
  name: IconSymbolName;
  size?: number;
  color: string | OpaqueColorValue;
  style?: StyleProp<TextStyle>;
  weight?: SymbolWeight;
}) {
  return <MaterialIcons color={color} size={size} name={MAPPING[name]} style={style} />;
}
