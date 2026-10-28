import React from 'react';

// RN style props can be (nested) arrays; react-dom writes them to
// CSSStyleDeclaration by numeric index, which jsdom 30 rejects
// ("'set' on proxy: trap returned falsish for property '0'"). Flatten to a
// single object before handing styles to the DOM.
const flattenStyle = (style: unknown): Record<string, unknown> | undefined => {
  if (!style || typeof style !== 'object') return undefined;
  if (Array.isArray(style)) {
    return Object.assign(
      {},
      ...style.flat(Number.POSITIVE_INFINITY).filter(Boolean).map(flattenStyle),
    );
  }
  return style as Record<string, unknown>;
};

const createMockComponent = (name: string) => {
  const Component = ({ style, ...props }: any) =>
    React.createElement(name, { ...props, style: flattenStyle(style) }, props.children);
  Component.displayName = name;
  return Component;
};

export const Text = createMockComponent('Text');
export const Button = createMockComponent('Button');
export const Card = Object.assign(createMockComponent('Card'), {
  Title: createMockComponent('Card.Title'),
  Content: createMockComponent('Card.Content'),
  Actions: createMockComponent('Card.Actions'),
  Cover: createMockComponent('Card.Cover'),
});
export const Surface = createMockComponent('Surface');
export const Chip = createMockComponent('Chip');
export const Divider = createMockComponent('Divider');
export const List = Object.assign(createMockComponent('List'), {
  Item: createMockComponent('List.Item'),
  Icon: createMockComponent('List.Icon'),
  Section: createMockComponent('List.Section'),
  Subheader: createMockComponent('List.Subheader'),
});
export const Avatar = {
  Text: createMockComponent('Avatar.Text'),
  Image: createMockComponent('Avatar.Image'),
  Icon: createMockComponent('Avatar.Icon'),
};
export const ActivityIndicator = createMockComponent('ActivityIndicator');
export const Searchbar = createMockComponent('Searchbar');
export const SegmentedButtons = createMockComponent('SegmentedButtons');
export const ProgressBar = createMockComponent('ProgressBar');
export const TextInput = Object.assign(createMockComponent('TextInput'), {
  Icon: createMockComponent('TextInput.Icon'),
});
export const Switch = createMockComponent('Switch');
export const Dialog = Object.assign(createMockComponent('Dialog'), {
  Title: createMockComponent('Dialog.Title'),
  Content: createMockComponent('Dialog.Content'),
  Actions: createMockComponent('Dialog.Actions'),
  Icon: createMockComponent('Dialog.Icon'),
});
export const Portal = createMockComponent('Portal');
export const Snackbar = createMockComponent('Snackbar');
export const TouchableRipple = createMockComponent('TouchableRipple');
export const IconButton = createMockComponent('IconButton');
export const Appbar = Object.assign(createMockComponent('Appbar'), {
  Header: createMockComponent('Appbar.Header'),
  Content: createMockComponent('Appbar.Content'),
  Action: createMockComponent('Appbar.Action'),
  BackAction: createMockComponent('Appbar.BackAction'),
});
export const Icon = createMockComponent('Icon');
export const BottomNavigation = Object.assign(createMockComponent('BottomNavigation'), {
  SceneMap: (scenes: any) => (props: any) => {
    const Scene = scenes[props.route.key];
    return Scene ? React.createElement(Scene) : null;
  },
});
export const RadioButton = Object.assign(createMockComponent('RadioButton'), {
  Group: createMockComponent('RadioButton.Group'),
  Item: createMockComponent('RadioButton.Item'),
});
export const Checkbox = Object.assign(createMockComponent('Checkbox'), {
  Item: createMockComponent('Checkbox.Item'),
});
export const Menu = Object.assign(createMockComponent('Menu'), {
  Item: createMockComponent('Menu.Item'),
});
export const Modal = createMockComponent('Modal');
export const DataTable = Object.assign(createMockComponent('DataTable'), {
  Header: createMockComponent('DataTable.Header'),
  Title: createMockComponent('DataTable.Title'),
  Row: createMockComponent('DataTable.Row'),
  Cell: createMockComponent('DataTable.Cell'),
});
export const MD3LightTheme = { colors: { primary: '#6200ee', onPrimary: '#fff', primaryContainer: '#eee', onPrimaryContainer: '#000', secondary: '#444', onSecondary: '#fff', secondaryContainer: '#eee', onSecondaryContainer: '#000', tertiary: '#444', onTertiary: '#fff', tertiaryContainer: '#eee', onTertiaryContainer: '#000', background: '#fff', surface: '#fff', onSurface: '#000', onSurfaceVariant: '#666', error: '#B00020', errorContainer: '#fde7e9', onErrorContainer: '#410002', outline: '#ccc', outlineVariant: '#eee', surfaceVariant: '#f0f0f0', surfaceWarm: '#fffbeb', dangerContainer: '#fee2e2', onDangerContainer: '#7f1d1d', successContainer: '#dcfce7', onSuccessContainer: '#14532d', elevation: { level1: '#f5f5f5' } } };
export const MD3DarkTheme = MD3LightTheme;
export const PaperProvider = ({ children }: any) => children;
export const adaptNavigationTheme = ({
  reactNavigationLight,
  reactNavigationDark,
  materialLight,
  materialDark,
}: any) => {
  const adaptOne = (theme: any, material: any) => ({
    ...theme,
    colors: {
      ...theme.colors,
      primary: material?.colors?.primary ?? theme.colors.primary,
      background: material?.colors?.background ?? theme.colors.background,
      card: material?.colors?.elevation?.level2 ?? theme.colors.card,
      text: material?.colors?.onSurface ?? theme.colors.text,
      border: material?.colors?.outline ?? theme.colors.border,
      notification: material?.colors?.error ?? theme.colors.notification,
    },
  });

  return {
    LightTheme: adaptOne(reactNavigationLight, materialLight),
    DarkTheme: adaptOne(reactNavigationDark, materialDark),
  };
};
export const useTheme = () => MD3LightTheme;
