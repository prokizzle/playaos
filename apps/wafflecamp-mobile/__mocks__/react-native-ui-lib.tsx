/**
 * Vitest mock for react-native-ui-lib
 *
 * Stubs the RNUI components and theming APIs used in the app.
 * Components render as simple DOM elements so tests can query by text,
 * placeholder, role, etc.
 */
import React from 'react';

// ---------------------------------------------------------------------------
// Theming stubs (no-ops)
// ---------------------------------------------------------------------------

const noop = () => {};

export const Colors: Record<string, any> = new Proxy(
  {
    loadColors: noop,
    loadSchemes: noop,
    setScheme: noop,
    getScheme: () => 'light',
    // Return rgb() format for colors used in rgbToRgba so tests can cover the conversion
    waffleWarning: 'rgb(234, 179, 8)',
    waffleSuccess: 'rgb(34, 197, 94)',
  },
  {
    get(target, prop) {
      if (prop in target) return (target as any)[prop as string];
      if (typeof prop === 'string' && prop.startsWith('$')) return '#000000';
      if (typeof prop === 'string') return '#F2A626';
      return undefined;
    },
  },
);

export const Typography: Record<string, any> = new Proxy(
  { loadTypographies: noop },
  {
    get(target, prop) {
      if (prop in target) return (target as any)[prop as string];
      if (typeof prop === 'string') return {};
      return undefined;
    },
  },
);

export const Spacings: Record<string, any> = new Proxy(
  { loadSpacings: noop },
  {
    get(target, prop) {
      if (prop in target) return (target as any)[prop as string];
      if (typeof prop === 'string') return 8;
      return undefined;
    },
  },
);

export const ThemeManager = {
  setComponentTheme: noop,
  setComponentForcedTheme: noop,
};

// ---------------------------------------------------------------------------
// Component stubs
// ---------------------------------------------------------------------------

export const Button = React.forwardRef(
  ({ label, onPress, disabled, ...rest }: any, ref: any) => (
    <button ref={ref} onClick={disabled ? undefined : onPress} disabled={disabled} {...rest}>
      {label}
    </button>
  ),
);
Button.displayName = 'Button';

export const Card = React.forwardRef(({ children, onPress, containerStyle, ...rest }: any, ref: any) => (
  <div ref={ref} onClick={onPress} {...rest}>
    {children}
  </div>
));
Card.displayName = 'Card';
(Card as any).Section = ({ children, ...rest }: any) => <div {...rest}>{children}</div>;

export const TextField = React.forwardRef(
  (
    {
      label,
      placeholder,
      value,
      onChangeText,
      validationMessage,
      hint,
      enableErrors,
      floatingPlaceholder,
      floatingPlaceholderColor,
      fieldStyle,
      containerStyle,
      ...rest
    }: any,
    ref: any,
  ) => (
    <div ref={ref}>
      {label && <label>{label}</label>}
      <input
        placeholder={placeholder}
        value={value || ''}
        onChange={(e: any) => onChangeText?.(e.target.value)}
        {...rest}
      />
      {validationMessage && <span>{validationMessage}</span>}
      {hint && !validationMessage && <span>{hint}</span>}
    </div>
  ),
);
TextField.displayName = 'TextField';

export const Dialog = ({ children, visible, onDismiss, bottom, containerStyle, panDirection, ...rest }: any) =>
  visible ? <div {...rest}>{children}</div> : null;
Dialog.displayName = 'Dialog';

export const Avatar = ({ label, source, size, labelColor, backgroundColor, onImageLoadError, accessibilityLabel, ...rest }: any) => (
  <div aria-label={accessibilityLabel} {...rest}>
    {source?.uri ? <img src={source.uri} alt={accessibilityLabel} onError={onImageLoadError} /> : <span>{label}</span>}
  </div>
);
Avatar.displayName = 'Avatar';

export const Chip = ({ label, onPress, labelStyle, containerStyle, backgroundColor, borderRadius, ...rest }: any) => (
  <button onClick={onPress} {...rest}>
    {label}
  </button>
);
Chip.displayName = 'Chip';

export const Wizard = Object.assign(
  ({ children, activeIndex, onActiveIndexChanged, containerStyle, ...rest }: any) => (
    <div {...rest}>{children}</div>
  ),
  {
    Step: ({ label, state, circleColor, ...rest }: any) => (
      <div {...rest}>
        <span>{label}</span>
      </div>
    ),
  },
);

export const WizardStepStates = {
  ENABLED: 'enabled',
  DISABLED: 'disabled',
  COMPLETED: 'completed',
  ERROR: 'error',
};

export const ProgressBar = ({ progress, progressColor, style, testID, ...rest }: any) => (
  <div data-testid={testID} role="progressbar" aria-valuenow={progress} {...rest} />
);
ProgressBar.displayName = 'ProgressBar';

export const SkeletonView = ({ width, height, borderRadius, showContent, accessibilityLabel, ...rest }: any) => (
  <div aria-label={accessibilityLabel || 'Loading'} {...rest} />
);
SkeletonView.displayName = 'SkeletonView';

export const LoaderScreen = ({ color, message, ...rest }: any) => (
  <div role="status" aria-label="Loading" {...rest}>
    {message && <span>{message}</span>}
  </div>
);
LoaderScreen.displayName = 'LoaderScreen';

export const StateScreen = ({ title, subtitle, ctaLabel, onCtaPress, ...rest }: any) => (
  <div {...rest}>
    {title && <span>{title}</span>}
    {subtitle && <span>{subtitle}</span>}
    {ctaLabel && <button onClick={onCtaPress}>{ctaLabel}</button>}
  </div>
);
StateScreen.displayName = 'StateScreen';

const ListItemComponent = React.forwardRef(({ children, onPress, style, containerStyle, activeOpacity, ...rest }: any, ref: any) => (
  <div ref={ref} onClick={onPress} {...rest}>
    {children}
  </div>
));
ListItemComponent.displayName = 'ListItem';
(ListItemComponent as any).Part = ({ children, left, middle, right, column, row, containerStyle, ...rest }: any) => (
  <div {...rest}>{children}</div>
);

export const ListItem = ListItemComponent;

export const ToastPresets = {
  GENERAL: 'general',
  SUCCESS: 'success',
  FAILURE: 'failure',
  OFFLINE: 'offline',
};

const ToastComponent = ({ visible, message, preset, position, autoDismiss, swipeable, onDismiss, ...rest }: any) =>
  visible ? <div role="alert" {...rest}><span>{message}</span></div> : null;
ToastComponent.displayName = 'Toast';
ToastComponent.presets = ToastPresets;

export const Incubator = {
  Toast: ToastComponent,
};

export const DateTimePicker = React.forwardRef(
  (
    {
      label,
      placeholder,
      hint,
      value,
      mode,
      onChange,
      dateTimeFormatter,
      minimumDate,
      maximumDate,
      migrate,
      ...rest
    }: any,
    ref: any,
  ) => (
    <div ref={ref}>
      {label && <label>{label}</label>}
      <input
        placeholder={placeholder}
        value={value && dateTimeFormatter ? dateTimeFormatter(value) : value?.toISOString?.() || ''}
        readOnly
        data-testid="date-picker-input"
        {...rest}
      />
      {/* Simulates date selection so tests can trigger onChange */}
      {onChange && (
        <button data-testid="date-picker-trigger" onClick={() => onChange(new Date('2024-07-04T00:00:00Z'))}>
          Pick
        </button>
      )}
      {hint && <span>{hint}</span>}
    </div>
  ),
);
DateTimePicker.displayName = 'DateTimePicker';

// ---------------------------------------------------------------------------
// New component stubs (RNUI adoption sweep)
// ---------------------------------------------------------------------------

export const ActionSheet = ({ visible, title, options, onDismiss, showCancelButton, ...rest }: any) =>
  visible ? (
    <div role="dialog" {...rest}>
      {title && <span>{title}</span>}
      {options?.map((opt: any, i: number) => (
        <button key={i} onClick={() => { opt.onPress?.(); onDismiss?.(); }}>{opt.label}</button>
      ))}
      {showCancelButton && <button onClick={onDismiss}>Cancel</button>}
    </div>
  ) : null;
ActionSheet.displayName = 'ActionSheet';

export const Picker = React.forwardRef(
  ({ label, placeholder, value, onChange, items, topBarProps, style, ...rest }: any, ref: any) => (
    <div ref={ref}>
      {label && <label>{label}</label>}
      <select
        value={value ?? ''}
        onChange={(e: any) => onChange?.(e.target.value)}
        {...rest}
      >
        {placeholder && <option value="">{placeholder}</option>}
        {items?.map((item: any) => (
          <option key={item.value} value={item.value}>{item.label}</option>
        ))}
      </select>
    </div>
  ),
);
Picker.displayName = 'Picker';
(Picker as any).Item = ({ label, value, ...rest }: any) => (
  <option value={value} {...rest}>{label}</option>
);

export const Checkbox = ({ value, onValueChange, label, color, ...rest }: any) => (
  <label {...rest}>
    <input type="checkbox" checked={value || false} onChange={() => onValueChange?.(!value)} />
    {label && <span>{label}</span>}
  </label>
);
Checkbox.displayName = 'Checkbox';

export const RadioGroup = ({ initialValue, value, onValueChange, children, ...rest }: any) => (
  <div role="radiogroup" data-value={value ?? initialValue} {...rest}>
    {React.Children.map(children, (child: any) =>
      child ? React.cloneElement(child, { _onValueChange: onValueChange, _selectedValue: value ?? initialValue }) : null,
    )}
  </div>
);
RadioGroup.displayName = 'RadioGroup';

export const RadioButton = ({ value, label, _onValueChange, _selectedValue, ...rest }: any) => (
  <label {...rest}>
    <input
      type="radio"
      checked={_selectedValue === value}
      onChange={() => _onValueChange?.(value)}
    />
    {label && <span>{label}</span>}
  </label>
);
RadioButton.displayName = 'RadioButton';

export const Switch = ({ value, onValueChange, onColor, offColor, disabled, ...rest }: any) => (
  <input
    type="checkbox"
    role="switch"
    checked={value || false}
    onChange={() => !disabled && onValueChange?.(!value)}
    disabled={disabled}
    {...rest}
  />
);
Switch.displayName = 'Switch';

export const SegmentedControl = ({ segments, initialIndex, onChangeIndex, ...rest }: any) => (
  <div role="tablist" {...rest}>
    {segments?.map((seg: any, i: number) => (
      <button key={i} role="tab" aria-selected={i === (initialIndex ?? 0)} onClick={() => onChangeIndex?.(i)}>
        {seg.label}
      </button>
    ))}
  </div>
);
SegmentedControl.displayName = 'SegmentedControl';

export const NumberInput = React.forwardRef(
  ({ initialNumber, onChangeNumber, label, placeholder, ...rest }: any, ref: any) => (
    <div ref={ref}>
      {label && <label>{label}</label>}
      <input
        type="number"
        value={initialNumber ?? ''}
        onChange={(e: any) => onChangeNumber?.({ type: 'change', number: parseFloat(e.target.value) || 0 })}
        placeholder={placeholder}
        {...rest}
      />
    </div>
  ),
);
NumberInput.displayName = 'NumberInput';

// Re-export RN's View/Text for callers that import { View, Text } from 'react-native-ui-lib'
export { View, Text } from 'react-native';
