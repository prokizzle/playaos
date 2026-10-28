---
name: rnui-codegen
description: >
  Generate React Native screens, features, and UI components using the react-native-ui-lib (RNUI) v8.2.4 component library.
  Use this skill whenever you're building React Native UI for the WaffleCamp app — whether it's a new screen,
  a form, a list, a modal flow, or any feature that involves composing UI components. Also use it when the user
  asks to "build a screen", "create a component", "add a form", "make a settings page", or any UI-related
  React Native work. If RNUI has a component for it, use it instead of rolling a custom one.
---

# RNUI Code Generation

Generate production-ready React Native screens and features using react-native-ui-lib components. The goal is to write code that's consistent with the WaffleCamp codebase: TypeScript, functional components with hooks, and RNUI components wherever they fit.

## Before You Start

Read the component reference to know what's available:

```
Read references/component-reference.md
```

This file has every RNUI v8.2.4 component with its full prop table. Skim the section headers to find the right component, then check its props before writing code.

## Component Selection

RNUI already solves most common UI patterns. Before building anything custom, check if one of these fits:

**Layout & Navigation**: `Card`, `ListItem`, `ExpandableSection`, `TabController`, `Carousel`, `GridList`, `GridView`

**Forms & Input**: `TextField`, `Picker`, `Switch`, `Checkbox`, `RadioButton`/`RadioGroup`, `DateTimePicker`, `NumberInput`, `Stepper`, `Slider`, `ChipsInput`, `MaskedInput`

**Feedback & State**: `Dialog`, `Modal`, `ActionSheet`, `Toast` (Incubator), `Hint`, `FeatureHighlight`, `LoaderScreen`, `StateScreen`, `SkeletonView`, `ProgressBar`, `ConnectionStatusBar`

**Interactive**: `Button`, `Chip`, `FloatingButton`, `SegmentedControl`, `Drawer`, `SortableList`, `SortableGridList`

**Display**: `Avatar`, `Timeline`, `Wizard`, `AnimatedImage`, `PageControl`, `StackAggregator`

If you're tempted to build a custom toggle, use `Switch`. A custom dropdown? Use `Picker`. A custom bottom sheet? Use `Dialog` with `bottom={true}`. The library is comprehensive — lean on it.

## Code Patterns

### Screen Template

Every screen follows this shape:

```tsx
import React, { useState, useCallback } from 'react';
import { View, Text, Button, Card } from 'react-native-ui-lib';

interface ScreenNameProps {
  // navigation props, route params, etc.
}

export default function ScreenName({ }: ScreenNameProps) {
  // state
  // data fetching hooks
  // handlers

  return (
    <View flex bg-$backgroundDefault>
      {/* screen content using RNUI components */}
    </View>
  );
}
```

Key conventions:
- TypeScript with explicit interfaces for props
- Functional components, never classes
- RNUI modifier props for spacing/colors (`padding-s4`, `marginT-s2`, `bg-$backgroundDefault`)
- Named exports for sub-components, default export for screens

### Form Pattern

Forms combine `TextField` validation with state management:

```tsx
import React, { useState, useCallback } from 'react';
import { View, TextField, Button, Picker, Switch, DateTimePicker } from 'react-native-ui-lib';

export default function EditProfileForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string>();
  const [notifications, setNotifications] = useState(true);

  const handleSubmit = useCallback(() => {
    // submit logic
  }, [name, email, role, notifications]);

  return (
    <View flex padding-s4>
      <TextField
        label="Full Name"
        value={name}
        onChangeText={setName}
        validate="required"
        validateOnBlur
        validationMessage="Name is required"
      />
      <TextField
        label="Email"
        value={email}
        onChangeText={setEmail}
        validate={['required', 'email']}
        validateOnBlur
        validationMessage={['Email is required', 'Invalid email']}
        marginT-s2
      />
      <Picker
        label="Role"
        value={role}
        onChange={setRole}
        items={[
          { label: 'Member', value: 'member' },
          { label: 'Admin', value: 'admin' },
        ]}
        marginT-s2
      />
      <View row spread marginT-s4>
        <Text text70>Push Notifications</Text>
        <Switch value={notifications} onValueChange={setNotifications} />
      </View>
      <Button label="Save" onPress={handleSubmit} marginT-s6 />
    </View>
  );
}
```

Use `TextField`'s built-in validators (`'required'`, `'email'`, `'url'`, `'number'`, `'price'`) instead of rolling your own. For custom validation, pass `(value) => boolean`.

### List with Swipe Actions

```tsx
import React from 'react';
import { FlatList } from 'react-native';
import { View, ListItem, Text, Avatar, Drawer } from 'react-native-ui-lib';

interface Item { id: string; name: string; avatar?: string; }

function SwipeableListItem({ item, onDelete }: { item: Item; onDelete: (id: string) => void }) {
  return (
    <Drawer
      rightItems={[{
        text: 'Delete',
        background: '#FF3B30',
        onPress: () => onDelete(item.id),
      }]}
      fullSwipeRight
      onFullSwipeRight={() => onDelete(item.id)}
    >
      <ListItem height={64} onPress={() => {}}>
        <ListItem.Part left>
          <Avatar source={{ uri: item.avatar }} label={item.name} size={40} marginR-s3 />
        </ListItem.Part>
        <ListItem.Part middle>
          <Text text70>{item.name}</Text>
        </ListItem.Part>
      </ListItem>
    </Drawer>
  );
}
```

### Loading States

Always handle loading, empty, and error states:

```tsx
if (isLoading) {
  return <LoaderScreen message="Loading..." />;
}

if (error) {
  return (
    <StateScreen
      title="Something went wrong"
      subtitle={error.message}
      ctaLabel="Try Again"
      onCtaPress={retry}
    />
  );
}

if (data.length === 0) {
  return (
    <StateScreen
      title="No items yet"
      subtitle="Add your first item to get started"
      ctaLabel="Add Item"
      onCtaPress={onAdd}
    />
  );
}
```

For skeleton placeholders while data loads:

```tsx
<SkeletonView template="LIST_ITEM" times={5} showContent={!isLoading}>
  {/* actual list content */}
</SkeletonView>
```

### Modal / Dialog Pattern

For simple confirmations, use `Dialog`. For complex flows, use `Modal`:

```tsx
// Simple confirmation
<Dialog
  visible={showConfirm}
  onDismiss={() => setShowConfirm(false)}
  panDirection="down"
>
  <View padding-s4>
    <Text text60>Delete item?</Text>
    <Text text70 marginT-s2>This can't be undone.</Text>
    <View row right marginT-s4>
      <Button label="Cancel" link onPress={() => setShowConfirm(false)} />
      <Button label="Delete" backgroundColor="#FF3B30" onPress={handleDelete} marginL-s2 />
    </View>
  </View>
</Dialog>
```

For bottom sheets, add `bottom` prop to `Dialog`. For action menus (camera/gallery/remove type choices), use `ActionSheet`.

### Toast Notifications

```tsx
import { Incubator } from 'react-native-ui-lib';
const { Toast } = Incubator;

<Toast
  visible={showToast}
  message="Changes saved"
  preset={Toast.presets.SUCCESS}
  position="bottom"
  autoDismiss={3000}
  onDismiss={() => setShowToast(false)}
/>
```

### Multi-step Wizard

```tsx
import { Wizard } from 'react-native-ui-lib';

const [activeStep, setActiveStep] = useState(0);
const steps = [
  { label: 'Personal Info', state: activeStep > 0 ? Wizard.States.COMPLETED : Wizard.States.ENABLED },
  { label: 'Documents', state: activeStep > 1 ? Wizard.States.COMPLETED : activeStep === 1 ? Wizard.States.ENABLED : Wizard.States.DISABLED },
  { label: 'Review', state: activeStep === 2 ? Wizard.States.ENABLED : Wizard.States.DISABLED },
];

<Wizard activeIndex={activeStep} onActiveIndexChanged={setActiveStep}>
  {steps.map((step, i) => (
    <Wizard.Step key={i} label={step.label} state={step.state} />
  ))}
</Wizard>
```

## Things to Watch For

**Don't mix paradigms.** If you're using RNUI's `View` with modifier props (`padding-s4`, `marginT-s2`), don't also pass a `style` prop with the same spacing values. Pick one approach per component.

**Toast is in Incubator.** Import it as `Incubator.Toast`, not directly from the top-level exports.

**Picker needs `items`, not `children`.** Unlike web selects, RNUI Picker takes an `items` array prop. Don't try to nest `<Picker.Item>` — pass `items={[{label, value}]}`.

**TextField validation runs on events.** Set `validateOnBlur` or `validateOnChange` — without one of these, validation messages won't appear even if `validate` is set.

**Card vs View.** Use `Card` when you need elevation/shadow and press behavior. Use `View` for plain layout containers. Don't wrap everything in Cards.

**Dialog vs Modal.** `Dialog` is for focused interactions (confirmations, simple forms). `Modal` is for full-screen takeovers. If you need keyboard avoidance in a modal form, use `Modal` with `useKeyboardAvoidingView`.

## Resources

### references/
- `component-reference.md` — Full RNUI v8.2.4 component catalog with every prop table. Read this before writing any component code to check available props and patterns.
