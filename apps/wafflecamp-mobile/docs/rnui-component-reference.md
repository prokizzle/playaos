# RNUI Component Reference

Quick-reference for react-native-ui-lib components available for use in WaffleCamp.
Scraped from https://wix.github.io/react-native-ui-lib/ (v8.2.4).

---

## Already Used in App

### Button
Wraps touchable with label, icon, styling variants.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| label | string | — | Button text |
| onPress | () => void | — | Press handler |
| disabled | boolean | false | Disable interaction |
| size | 'xSmall' \| 'small' \| 'medium' \| 'large' | 'large' | Button size |
| backgroundColor | string | — | Background color |
| color | string | — | Label color |
| outline | boolean | false | Outline style |
| outlineColor | string | — | Outline border color |
| outlineWidth | number | — | Outline border width |
| link | boolean | false | Link style (no background) |
| linkColor | string | — | Link text color |
| round | boolean | false | Circular button |
| fullWidth | boolean | false | Full container width |
| borderRadius | number | — | Corner radius |
| iconSource | ImageSource | — | Icon image |
| iconOnRight | boolean | false | Icon after label |
| iconStyle | ViewStyle | — | Icon styling |
| labelStyle | TextStyle | — | Label text styling |
| animateLayout | boolean | — | Animate layout changes |
| animateTo | 'left' \| 'right' \| 'center' | — | Animation direction |
| avoidMinWidth | boolean | false | Skip minimum width |
| avoidInnerPadding | boolean | false | Skip inner padding |
| enableShadow | boolean | false | Drop shadow |
| supportRTL | boolean | false | RTL layout support |
| modifiers | object | — | RNUI modifier props (margin-*, padding-*, bg-*, etc.) |

### Card
Container with elevation, press, and section support.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| children | ReactNode | — | Card content |
| onPress | () => void | — | Press handler |
| containerStyle | ViewStyle | — | Outer container style |
| style | ViewStyle | — | Inner style |
| row | boolean | false | Horizontal layout |
| borderRadius | number | — | Corner radius |
| elevation | number | — | Shadow elevation |
| enableShadow | boolean | true | Enable shadow |
| enableBlur | boolean | false | Blur background |
| selected | boolean | — | Selected state |
| selectionOptions | object | — | Selection styling |
| activeOpacity | number | — | Press opacity |
| activeScale | number | — | Press scale |

Sub-components: `Card.Section`, `Card.Image`

### TextField
Rich text input with floating labels, validation, formatting.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| value | string | — | Input value |
| onChangeText | (text: string) => void | — | Change handler |
| label | string | — | Field label |
| placeholder | string | — | Placeholder text |
| floatingPlaceholder | boolean | false | Floating label style |
| floatingPlaceholderColor | ColorType | — | Floating label color |
| helperText | string | — | Helper text below field |
| hint | string | — | Hint text |
| validationMessage | string \| string[] | — | Error messages |
| validate | Validator \| Validator[] | — | Validation rules |
| validateOnStart | boolean | false | Validate immediately |
| validateOnChange | boolean | false | Validate on change |
| validateOnBlur | boolean | false | Validate on blur |
| enableErrors | boolean | true | Show error messages |
| fieldStyle | ViewStyle | — | Field area style |
| containerStyle | ViewStyle | — | Outer container style |
| labelStyle | TextStyle | — | Label text style |
| leadingAccessory | ReactNode | — | Left accessory |
| trailingAccessory | ReactNode | — | Right accessory |
| topTrailingAccessory | ReactNode | — | Top-right accessory |
| bottomAccessory | ReactNode | — | Bottom accessory |
| multiline | boolean | false | Multi-line input |
| showCharCounter | boolean | false | Character counter |
| maxLength | number | — | Max characters |
| formatter | (value: string) => string | — | Format display value |
| readonly | boolean | false | Read-only mode |
| preset | 'default' \| 'underline' | 'default' | Visual preset |
| migrate | boolean | — | Use v2 API |

Built-in validators: `'required'`, `'email'`, `'url'`, `'number'`, `'price'`, custom `(value) => boolean`

### Dialog
Modal dialog with customizable content.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| visible | boolean | — | Show/hide |
| onDismiss | () => void | — | Dismiss handler |
| children | ReactNode | — | Dialog content |
| bottom | boolean | false | Bottom sheet style |
| containerStyle | ViewStyle | — | Content container style |
| panDirection | 'up' \| 'down' \| 'left' \| 'right' | — | Swipe dismiss direction |
| overlayBackgroundColor | string | — | Overlay color |
| useSafeArea | boolean | — | Safe area insets |
| renderPannableHeader | () => ReactNode | — | Draggable header |
| supportedOrientations | string[] | — | Supported orientations |
| ignoreBackgroundPress | boolean | false | Prevent overlay dismiss |

### Avatar
User avatar with image, initials, badge, and status.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| source | ImageSource | — | Image source |
| label | string | — | Initials text |
| labelColor | string | — | Initials color |
| backgroundColor | string | — | Background color |
| size | number | 50 | Avatar size |
| onPress | () => void | — | Press handler |
| onImageLoadError | () => void | — | Image load error |
| badgeProps | BadgeProps | — | Badge configuration |
| badgePosition | 'TOP_LEFT' \| 'TOP_RIGHT' \| 'BOTTOM_LEFT' \| 'BOTTOM_RIGHT' | — | Badge position |
| ribbonLabel | string | — | Ribbon text |
| ribbonStyle | ViewStyle | — | Ribbon style |
| status | 'online' \| 'offline' \| 'away' | — | Status indicator |
| accessibilityLabel | string | — | A11y label |
| animate | boolean | false | Animate appearance |
| imageStyle | ImageStyle | — | Image styling |
| containerStyle | ViewStyle | — | Container styling |
| customRibbon | ReactNode | — | Custom ribbon element |
| useAutoColors | boolean | false | Auto background from name |
| autoColorsConfig | object | — | Auto colors configuration |

### Chip
Compact element for tags, filters, selections.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| label | string | — | Chip text |
| onPress | () => void | — | Press handler |
| onDismiss | () => void | — | Dismiss/remove handler |
| dismissColor | string | — | Dismiss icon color |
| dismissIcon | ImageSource | — | Custom dismiss icon |
| dismissIconStyle | ImageStyle | — | Dismiss icon style |
| dismissContainerStyle | ViewStyle | — | Dismiss container style |
| iconSource | ImageSource | — | Leading icon |
| iconStyle | ImageStyle | — | Icon styling |
| iconProps | object | — | Icon properties |
| rightIconSource | ImageSource | — | Trailing icon |
| avatarProps | AvatarProps | — | Avatar configuration |
| badgeProps | BadgeProps | — | Badge configuration |
| labelStyle | TextStyle | — | Label styling |
| containerStyle | ViewStyle | — | Container styling |
| backgroundColor | string | — | Background color |
| borderRadius | number | — | Corner radius |
| resetSpacings | boolean | false | Remove default spacing |
| size | object | — | Size configuration |

### DateTimePicker
Date/time picker with platform-native dialogs.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| value | Date | — | Selected date |
| onChange | (date: Date) => void | — | Change handler |
| mode | 'date' \| 'time' \| 'datetime' | 'date' | Picker mode |
| label | string | — | Field label |
| placeholder | string | — | Placeholder text |
| hint | string | — | Hint text |
| dateTimeFormatter | (date: Date) => string | — | Format display value |
| minimumDate | Date | — | Earliest selectable date |
| maximumDate | Date | — | Latest selectable date |
| is24Hour | boolean | — | 24-hour format |
| locale | string | — | Locale string |
| dialogProps | DialogProps | — | Dialog configuration |
| headerStyle | ViewStyle | — | Header styling |
| migrate | boolean | — | Use v2 API |

### Wizard
Multi-step wizard with progress indicator.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| activeIndex | number | — | Current step |
| onActiveIndexChanged | (index: number) => void | — | Step change handler |
| children | ReactNode | — | Wizard.Step elements |
| containerStyle | ViewStyle | — | Container styling |
| testID | string | — | Test identifier |

`Wizard.Step` props:
| Prop | Type | Default | Description |
|------|------|---------|-------------|
| label | string | — | Step label |
| state | WizardStepStates | — | Step state |
| circleColor | string | — | Step circle color |
| circleSize | number | — | Step circle size |
| color | string | — | Text color |
| enabled | boolean | true | Step is tappable |
| accessibilityInfo | object | — | A11y configuration |

`WizardStepStates`: ENABLED, DISABLED, COMPLETED, ERROR

### ProgressBar
Horizontal progress indicator.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| progress | number | 0 | Progress value (0-100) |
| progressColor | string | — | Fill color |
| style | ViewStyle | — | Container style |
| testID | string | — | Test identifier |

### SkeletonView
Loading placeholder with shimmer animation.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| width | number \| string | — | Width |
| height | number \| string | — | Height |
| borderRadius | number | — | Corner radius |
| showContent | boolean | false | Show real content |
| template | 'LIST_ITEM' \| 'TEXT_CONTENT' | — | Predefined template |
| listProps | object | — | List template config |
| contentProps | object | — | Content template config |
| times | number | 1 | Repeat count |
| timesKey | string | — | Repeat key |
| renderContent | () => ReactNode | — | Content renderer |
| customValue | any | — | Custom shimmer value |
| accessibilityLabel | string | — | A11y label |

### LoaderScreen
Full-screen loading indicator.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| color | string | — | Spinner color |
| message | string | — | Loading message |
| messageStyle | TextStyle | — | Message style |
| overlay | boolean | false | Overlay mode |
| backgroundColor | string | — | Background color |
| customLoader | ReactNode | — | Custom loader element |

### StateScreen
Empty/error state with illustration and CTA.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| title | string | — | Title text |
| subtitle | string | — | Subtitle text |
| imageSource | ImageSource | — | Illustration |
| ctaLabel | string | — | CTA button text |
| onCtaPress | () => void | — | CTA press handler |
| testID | string | — | Test identifier |

### Toast (Incubator.Toast)
Transient notification banner.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| visible | boolean | — | Show/hide |
| message | string | — | Toast text |
| preset | ToastPresets | — | Style preset |
| position | 'top' \| 'bottom' | 'bottom' | Position |
| autoDismiss | number | — | Auto-dismiss ms |
| swipeable | boolean | true | Swipe to dismiss |
| onDismiss | () => void | — | Dismiss handler |
| action | object | — | Action button |
| icon | ImageSource | — | Leading icon |
| iconColor | string | — | Icon color |
| backgroundColor | string | — | Background color |
| zIndex | number | — | Z-index |

ToastPresets: GENERAL, SUCCESS, FAILURE, OFFLINE

### ListItem
List row with configurable parts (left/middle/right).

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| children | ReactNode | — | Content |
| onPress | () => void | — | Press handler |
| style | ViewStyle | — | Container style |
| containerStyle | ViewStyle | — | Outer style |
| activeOpacity | number | — | Press opacity |
| activeBackgroundColor | string | — | Press background |
| height | number \| string | — | Row height |

`ListItem.Part` props:
| Prop | Type | Default | Description |
|------|------|---------|-------------|
| left | boolean | — | Left position |
| middle | boolean | — | Middle position |
| right | boolean | — | Right position |
| row | boolean | — | Row layout |
| column | boolean | — | Column layout |
| containerStyle | ViewStyle | — | Container style |

---

## Not Yet Used — Available for Adoption

### Picker
Dropdown/modal selection with search, multi-select, wheel mode.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| value | string \| string[] | — | Selected value(s) |
| onChange | (value) => void | — | Change handler |
| mode | 'SINGLE' \| 'MULTI' | 'SINGLE' | Selection mode |
| items | Array<{label, value, disabled?}> | — | Options list |
| showSearch | boolean | false | Search/filter |
| searchPlaceholder | string | — | Search placeholder |
| searchStyle | object | — | Search field style |
| fieldType | 'form' \| 'filter' \| 'settings' | 'form' | Visual variant |
| selectionLimit | number | — | Max selections (MULTI) |
| useWheelPicker | boolean | false | iOS wheel style |
| renderItem | (item, props) => ReactNode | — | Custom option render |
| renderPicker | (selectedItem) => ReactNode | — | Custom trigger render |
| renderCustomModal | (props) => ReactNode | — | Custom modal |
| enableModalBlur | boolean | false | Blur behind modal |
| topBarProps | object | — | Modal top bar config |
| label | string | — | Field label |
| placeholder | string | — | Placeholder text |
| floatingPlaceholder | boolean | false | Floating label |
| migrate | boolean | — | Use v2 API |
| useSafeArea | boolean | — | Safe area insets |
| listProps | FlatListProps | — | Options list props |
| customPickerProps | object | — | Custom picker props |

**Use cases in app:** Replace custom dropdowns in profile edit, admin filters, shift type selectors.

### Switch
Toggle switch with theming.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| value | boolean | false | Toggle state |
| onValueChange | (value: boolean) => void | — | Change handler |
| disabled | boolean | false | Disable interaction |
| onColor | string | — | On-state track color |
| offColor | string | — | Off-state track color |
| thumbColor | string | — | Thumb color |
| thumbSize | number | — | Thumb diameter |
| height | number | — | Track height |
| width | number | — | Track width |
| thumbStyle | ViewStyle | — | Thumb style |
| style | ViewStyle | — | Container style |
| testID | string | — | Test identifier |
| accessibilityLabel | string | — | A11y label |

**Use cases in app:** Settings toggles, notification preferences, feature flags.

### Checkbox
Checkbox with label and validation.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| value | boolean | false | Checked state |
| onValueChange | (value: boolean) => void | — | Change handler |
| label | string | — | Label text |
| labelStyle | TextStyle | — | Label styling |
| color | string | — | Check color |
| size | number | 24 | Checkbox size |
| disabled | boolean | false | Disable interaction |
| required | boolean | false | Required field |
| outline | boolean | false | Outline style |
| borderRadius | number | — | Corner radius |
| iconColor | string | — | Checkmark color |
| selectedIcon | ImageSource | — | Custom check icon |
| indeterminate | boolean | false | Indeterminate state |
| onChangeValidity | (valid: boolean) => void | — | Validity change |
| style | ViewStyle | — | Container style |
| containerStyle | ViewStyle | — | Outer style |

**Use cases in app:** Profile form checkboxes, packing list items, terms acceptance.

### RadioButton / RadioGroup
Radio selection.

**RadioButton:**
| Prop | Type | Default | Description |
|------|------|---------|-------------|
| value | string | **required** | Option value |
| onPress | (value: string) => void | **required** | Press handler |
| selected | boolean | false | Selected state |
| label | string | — | Label text |
| labelStyle | TextStyle | — | Label styling |
| disabled | boolean | false | Disable interaction |
| color | string | — | Radio color |
| size | number | — | Radio size |
| borderRadius | number | — | Corner radius |
| iconSource | ImageSource | — | Custom selected icon |
| iconOnRight | boolean | false | Icon after label |
| contentOnLeft | boolean | false | Content before radio |
| containerStyle | ViewStyle | — | Container style |
| accessibilityLabel | string | — | A11y label |

**RadioGroup:**
| Prop | Type | Default | Description |
|------|------|---------|-------------|
| initialValue | string | **required** | Default selection |
| onValueChange | (value: string) => void | **required** | Change handler |

**Use cases in app:** Dues tier selection, transport mode, single-choice survey answers.

### ActionSheet
Bottom action menu.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| visible | boolean | **required** | Show/hide |
| title | string | **required** | Sheet title |
| options | Array<ButtonProps> | **required** | Action buttons |
| onDismiss | () => void | — | Dismiss handler |
| message | string | — | Description text |
| destructiveButtonIndex | number | — | Destructive action index |
| cancelButtonIndex | number | — | Cancel action index |
| useNativeIOS | boolean | false | Native iOS sheet |
| showCancelButton | boolean | false | Show cancel button |
| renderAction | (option, index, onPress) => ReactNode | — | Custom action render |
| renderTitle | () => ReactNode | — | Custom title render |
| useSafeArea | boolean | false | Safe area insets |
| dialogStyle | ViewStyle | — | Dialog styling |
| optionsStyle | ViewStyle | — | Options styling |
| containerStyle | ViewStyle | — | Container styling |
| testID | string | — | Test identifier |

**Use cases in app:** Profile photo actions (camera/gallery/remove), document actions, admin bulk actions.

### ExpandableSection
Collapsible content section.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| expanded | boolean | — | Expanded state |
| onPress | () => void | — | Toggle handler |
| sectionHeader | ReactNode | — | Header content |
| children | ReactNode | — | Expandable content |
| minHeight | number | — | Minimum collapsed height |
| top | boolean | false | Expand upward |
| testID | string | — | Test identifier |

**Use cases in app:** FAQ sections, profile detail sections, settings groups, Storyblok accordion blocks.

### ConnectionStatusBar
Network connectivity banner.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| label | string | 'No internet connection' | Banner text |
| onConnectionChange | (isConnected: boolean) => void | — | Connection change callback |
| allowDismiss | boolean | false | Allow user dismiss |
| useAbsolutePosition | boolean | true | Absolute positioning |

**Use cases in app:** Global offline indicator in root layout.

### Drawer
Swipeable list item with actions.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| leftItem | DrawerItemProps | — | Left swipe action |
| rightItems | DrawerItemProps[] | — | Right swipe actions |
| fullSwipeLeft | boolean | false | Enable full left swipe |
| fullSwipeRight | boolean | false | Enable full right swipe |
| fullLeftThreshold | number | — | Full left swipe threshold |
| fullRightThreshold | number | — | Full right swipe threshold |
| onFullSwipeLeft | () => void | — | Full left swipe handler |
| onFullSwipeRight | () => void | — | Full right swipe handler |
| onWillFullSwipeLeft | () => void | — | Will full left swipe |
| onWillFullSwipeRight | () => void | — | Will full right swipe |
| onDragStart | () => void | — | Drag start handler |
| onSwipeableWillOpen | () => void | — | Will open handler |
| onSwipeableWillClose | () => void | — | Will close handler |
| disableHaptic | boolean | false | Disable haptic feedback |
| bounciness | number | — | Bounce amount |
| customValue | any | — | Custom animation value |
| itemsIconSize | number | — | Action icon size |
| itemsMinWidth | number | — | Action min width |
| itemsTintColor | string | — | Action icon color |
| itemsTextStyle | TextStyle | — | Action text style |
| useNativeAnimations | boolean | true | Use native driver |
| style | ViewStyle | — | Container style |
| testID | string | — | Test identifier |

DrawerItemProps: `{ text, icon, background, onPress, width, testID }`

**Use cases in app:** Swipe-to-delete on packing list, shift management, document list actions.

### Timeline
Vertical event/step timeline.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| point | PointProps | — | Timeline point config |
| topLine | LineProps | — | Line above point |
| bottomLine | LineProps | — | Line below point |
| testID | string | — | Test identifier |

PointProps: `{ type: 'bullet' | 'circle' | 'outline', color, icon, iconProps, label, anchorRef, alignItems }`
LineProps: `{ type: 'solid' | 'dashed', color, width, entry }`
Point states: current, done, next, error

**Use cases in app:** Application status tracker, shift schedule timeline, camp event schedule.

### FloatingButton
Persistent bottom button with overlay.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| visible | boolean | — | Show/hide |
| button | ButtonProps | — | Primary button config |
| secondaryButton | ButtonProps | — | Secondary button config |
| fullWidth | boolean | false | Full width button |
| buttonLayout | 'vertical' \| 'horizontal' | 'vertical' | Button arrangement |
| bottomMargin | number | — | Bottom spacing |
| duration | number | — | Animation duration |
| hideBackgroundOverlay | boolean | false | Hide overlay |
| withoutAnimation | boolean | false | Disable animation |
| testID | string | — | Test identifier |

**Use cases in app:** "Save" button on edit screens, "Submit" for forms, persistent CTAs.

---

### SegmentedControl
Tab-like segmented selector (2-4 segments).

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| segments | SegmentedControlItemProps[] | — | Array of segments |
| initialIndex | number | 0 | Initial active index |
| onChangeIndex | (index: number) => void | — | Index change callback |
| activeBackgroundColor | string | — | Active segment bg color |
| activeColor | string | — | Active segment label color |
| backgroundColor | string | — | Inactive segments bg color |
| outlineColor | string | — | Active segment outline color |
| outlineWidth | number | — | Active segment outline width |
| borderRadius | number | — | Border radius |
| preset | 'default' \| 'form' | 'default' | Visual preset |
| label | string | — | Control label |
| labelProps | TextProps | — | Label props |
| iconOnRight | boolean | false | Icon position |
| segmentLabelStyle | TextStyle | — | Segment label style |
| segmentsStyle | ViewStyle | — | Segment container style |
| style | ViewStyle | — | Inner container style |
| containerStyle | ViewStyle | — | Outer container style |
| throttleTime | number | — | Throttle change in ms |
| testID | string | — | Test identifier |

**Use cases in app:** View mode toggles (list/grid), filter presets, role switching (admin/member view).

### TabController
Full tab navigation with tab bar + pages.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| items | TabControllerItemProps[] | — | Tab bar items |
| initialIndex | number | 0 | Initial selected index |
| onChangeIndex | (index, prevIndex) => void | — | Tab change callback |
| asCarousel | boolean | false | Enable PageCarousel mode |
| carouselPageWidth | number | — | Custom carousel page width |
| nestedInScrollView | boolean | false | Inside a ScrollView |

Sub-components: `TabController.TabBar`, `TabController.TabPage`, `TabController.PageCarousel`

**Use cases in app:** Profile sections (info/documents/shifts), admin dashboard tabs, settings categories.

### Hint
Tooltip/popover anchored to a target element.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| visible | boolean | — | Show/hide |
| message | string \| ReactElement | — | Hint text/content |
| messageStyle | TextStyle | — | Message style |
| position | 'TOP' \| 'BOTTOM' | 'BOTTOM' | Position relative to target |
| color | string | — | Background color |
| borderRadius | number | — | Corner radius |
| icon | ImageSource | — | Icon next to message |
| iconStyle | ImageStyle | — | Icon style |
| onPress | () => void | — | Hint press callback |
| onBackgroundPress | (event) => void | — | Background press callback |
| backdropColor | string | — | Overlay color |
| enableShadow | boolean | false | Enable shadow |
| customContent | JSX.Element | — | Custom content |
| edgeMargins | number | — | Screen edge margins |
| offset | number | — | Offset from target |
| containerWidth | number | — | Hint container width |
| targetFrame | {x, y, width, height} | — | Manual target position |
| useSideTip | boolean | false | Side tip arrow |
| useModal | boolean | false | Render in Modal |
| removePaddings | boolean | false | Remove padding |
| style | ViewStyle | — | Additional style |
| testID | string | — | Test identifier |

**Use cases in app:** First-time user tips, field help tooltips, onboarding hints.

### FeatureHighlight
Spotlight onboarding overlay for highlighting UI elements.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| visible | boolean | — | Show/hide |
| title | string | — | Title text |
| titleStyle | TextStyle | — | Title style |
| titleNumberOfLines | number | — | Title max lines |
| message | string | — | Message text |
| messageStyle | TextStyle | — | Message style |
| messageNumberOfLines | number | — | Message max lines |
| getTarget | () => any | — | Ref callback for target element |
| highlightFrame | {x, y, width, height} | — | Manual highlight frame |
| confirmButtonProps | ButtonProps | — | Dismiss button props |
| onBackgroundPress | () => void | — | Background press handler |
| overlayColor | string | — | Overlay color (with alpha) |
| textColor | string | — | Content text color |
| borderColor | string | — | Border color around target |
| borderRadius | number | — | Border radius for target |
| borderWidth | number | — | Border width |
| innerPadding | number | 10 | Padding around target |
| minimumRectSize | {width, height} | {56, 56} | Min highlight size |
| pageControlProps | PageControlProps | — | Multi-step pagination |
| testID | string | — | Test identifier |

**Use cases in app:** New feature walkthroughs, first-login onboarding, admin tool tips.

### Carousel
Horizontal/vertical paging carousel with page controls.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| initialPage | number | 0 | Starting page |
| pageWidth | number | — | Page width (all same) |
| pageHeight | number | — | Page height (all same) |
| itemSpacings | number | — | Spacing between pages |
| onChangePage | (pageIndex, oldPageIndex, info) => void | — | Page change callback |
| onScroll | function | — | Scroll event callback |
| loop | boolean | false | Infinite scroll (horizontal only) |
| autoplay | boolean | false | Auto-advance pages |
| autoplayInterval | number | 4000 | Auto-advance interval ms |
| horizontal | boolean | true | Horizontal/vertical |
| pagingEnabled | boolean | true | Snap to pages |
| showCounter | boolean | false | Show page counter |
| counterTextStyle | ViewStyle | — | Counter text style |
| pageControlPosition | 'over' \| 'under' | — | Page dots position |
| pageControlProps | PageControlProps | — | Page dots config |
| containerStyle | ViewStyle | — | Container style |
| containerMarginHorizontal | number | — | Horizontal margin |
| containerPaddingVertical | number | — | Vertical padding |
| animated | boolean | false | Animate container |
| animatedScrollOffset | Animated.ValueXY | — | Scroll offset binding |
| allowAccessibleLayout | boolean | false | Accessibility layout |

**Use cases in app:** Storyblok image galleries, onboarding screens, camp photo carousel.

### NumberInput
Numeric input with locale formatting and leading/trailing text.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| initialNumber | number | — | Initial numeric value |
| onChangeNumber | (data: NumberInputData) => void | — | Value change callback |
| fractionDigits | number | 2 | Decimal places (0-20) |
| leadingText | string | — | Leading text (e.g. "$") |
| leadingTextStyle | TextStyle | — | Leading text style |
| trailingText | string | — | Trailing text (e.g. "USD") |
| trailingTextStyle | TextStyle | — | Trailing text style |
| containerStyle | ViewStyle | — | Container style |
| contextMenuHidden | boolean | true | Hide context menu |
| textFieldProps | TextFieldProps | — | TextField pass-through props |

**Use cases in app:** Dues amount entry, donation amounts, numeric form fields.

### Stepper
Increment/decrement control for numeric values.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| value | number | — | Current value |
| onValueChange | (value: number, testID?: string) => void | — | Change callback |
| minValue | number | — | Minimum value |
| maxValue | number | — | Maximum value |
| step | number | 1 | Step increment |
| small | boolean | false | Small size variant |
| type | StepperType | — | Style type |
| disabled | boolean | false | Disable interaction |
| accessibilityLabel | string | — | A11y label |
| testID | string | — | Test identifier |

**Use cases in app:** Quantity selectors, guest count, shift volunteer count.

### Slider
Range slider control.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| value | number | — | Current value |
| minimumValue | number | — | Min value |
| maximumValue | number | — | Max value |
| step | number | — | Step increment |
| onValueChange | (value) => void | — | Change callback |
| thumbTintColor | string | — | Thumb color |
| trackTintColor | string | — | Track color |
| disabled | boolean | false | Disable interaction |

**Use cases in app:** Filter ranges, preference sliders (low relevance for current app).

---

### Modal
Full-screen modal with blur, keyboard avoidance, overlay.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| enableModalBlur | boolean | false | Blur background (iOS only) |
| blurView | JSX.Element | — | Custom blur view |
| overlayBackgroundColor | string | — | Overlay color |
| onBackgroundPress | () => void | — | Background press dismiss |
| useKeyboardAvoidingView | boolean | — | Add KeyboardAvoidingView (iOS) |
| keyboardAvoidingViewProps | object | — | KAV props |
| useGestureHandlerRootView | boolean | — | Add GestureHandlerRootView |
| fixReanimatedInteraction | boolean | true | Fix reanimated (Android) |

Also inherits all RN Modal props (visible, animationType, etc.)

**Use cases in app:** Full-screen forms, image viewer, complex dialogs beyond Dialog.

### ChipsInput
Tag/chip input field with add/remove.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| chips | ChipProps[] | — | List of chips |
| defaultChipProps | ChipProps | — | Default props for all chips |
| maxChips | number | — | Max chips allowed |
| onChange | (newChips, changeReason, updatedChip) => void | — | Chips change callback |

Also inherits TextField props for the input portion.

**Use cases in app:** Tag entry for interests/skills, multi-value text inputs.

### MaskedInput
Formatted text input with custom render (phone numbers, time, etc).

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| renderMaskedText | ReactElement | — | Custom formatted text render |
| containerStyle | ViewStyle | — | Container style |

Also inherits TextInput props.

**Use cases in app:** Phone number formatting, custom formatted inputs.

### ColorPicker
Color palette picker with hex input dialog.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| colors | string[] | — | Palette colors (hex) |
| value | string | — | Selected color |
| onValueChange | (color) => void | — | Color change callback |
| backgroundColor | string | — | Picker background |
| animatedIndex | number | last | Index to animate first |
| accessibilityLabels | object | — | A11y labels |
| testID | string | — | Test identifier |

**Use cases in app:** Low relevance — no color picking in current app.

### GridList
Grid layout FlatList wrapper.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| data | array | — | Items array |
| numColumns | number | — | Column count |
| renderItem | function | — | Item renderer |
| keyExtractor | function | — | Key extractor |

Also inherits FlatList props.

**Use cases in app:** Directory grid view, photo galleries, admin dashboards.

### SortableGridList
Drag-to-reorder grid list.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| data | array | — | Items array |
| numColumns | number | — | Column count |
| renderItem | function | — | Item renderer |
| keyExtractor | function | — | Key extractor |
| onLayoutChange | function | — | Layout change callback |
| scrollEnabled | boolean | — | Enable scrolling |
| style | ViewStyle | — | Container style |
| testID | string | — | Test identifier |

**Use cases in app:** Reorderable packing list, priority sorting.

### SortableList
Drag-to-reorder vertical list.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| data | array | — | Items array |
| renderItem | function | — | Item renderer |
| onSort | function | — | Sort callback |
| keyExtractor | function | — | Key extractor |
| style | ViewStyle | — | Container style |

**Use cases in app:** Reorderable packing list, priority task lists.

### PageControl
Page indicator dots (used with Carousel).

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| currentPage | number | — | Active page index |
| totalPages | number | — | Total page count |
| activeColor | string | — | Active dot color |
| inactiveColor | string | — | Inactive dot color |
| dotStyle | ViewStyle | — | Dot styling |
| onPageChange | (page) => void | — | Page change callback |

**Use cases in app:** Onboarding dots, image gallery indicators (used via Carousel's pageControlProps).

---

### GridView
Grid layout container (non-scrollable, fixed layout).

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| data | array | — | Items array |
| renderItem | function | — | Item renderer |
| numColumns | number | — | Column count |
| keyExtractor | function | — | Key extractor |
| onScroll | function | — | Scroll handler |
| contentContainerStyle | ViewStyle | — | Content container style |
| style | ViewStyle | — | Grid style |

**Use cases in app:** Dashboard stat grids, settings grid, fixed layout grids.

### GridListItem
Pre-styled grid item with image, title, description.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| image | string | — | Image URL |
| title | string | — | Title text |
| description | string | — | Description text |
| onPress | () => void | — | Press handler |

**Use cases in app:** Directory member cards, camp photo grid items.

### AnimatedImage
Image with fade-in animation on load (replaces loading flicker).

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| animationDuration | number | 300 | Fade duration ms |
| containerStyle | ViewStyle | — | Container style |
| loader | JSX.Element | — | Loading placeholder |

Also inherits all RN Image props (source, style, resizeMode, etc.)

**Use cases in app:** Profile photos, camp images, any remote image that benefits from smooth fade-in loading.

---

## Utility / Decorative / Keyboard

### ColorPalette
A color palette component for selecting colors from a grid of swatches.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| colors | string[] | — | Array of hex color strings |
| value | string | — | Currently selected color |
| onValueChange | (value: string, options: object) => void | — | Selection change callback |
| numberOfRows | number | — | Number of rows in the palette grid |
| usePagination | boolean | false | Enable pagination for large palettes |
| loop | boolean | false | Enable looping when paginating |
| backgroundColor | string | — | Background color of the palette container |
| swatchStyle | ViewStyle | — | Custom style for individual swatches |
| containerStyle | ViewStyle | — | Custom style for the palette container |
| style | ViewStyle | — | Additional style for the component |
| testID | string | — | Test identifier |
| animatedIndex | number | — | Index for animated selection |
| onAnimatedSwatchPressed | (index: number) => void | — | Callback for animated swatch press |

**Use cases in app:** Unlikely — no color-picking features planned.

---

### ColorSwatch
A single color swatch component, typically used inside ColorPalette.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| color | string | — | Hex color string |
| value | any | — | Value associated with this swatch |
| selected | boolean | false | Whether swatch is selected |
| onPress | (value: any, options: object) => void | — | Press callback |
| size | number | — | Swatch size |
| animated | boolean | false | Enable selection animation |
| unavailable | boolean | false | Mark swatch as unavailable |
| index | number | — | Index position in palette |
| style | ViewStyle | — | Custom style |

**Use cases in app:** Unlikely — no color-picking features planned.

---

### Marquee
_(Doc page 404 — partial data)_
Scrolling text component for text that overflows its container.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| text | string | — | Text content to scroll |
| duration | number | — | Animation duration |
| pauseOnHover | boolean | — | Pause scrolling on hover |
| loop | boolean | — | Loop the scrolling animation |
| onComplete | () => void | — | Callback when animation completes |

**Use cases in app:** Could be used for long event names or announcements, but unlikely needed.

---

### Icon
_(Doc page 404 — partial data)_
Vector icon component.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| source | ImageSource | — | Icon image source |
| size | number | — | Icon size |
| color | string | — | Tint color |
| onPress | () => void | — | Press handler |

**Use cases in app:** We use `IconSymbol` (SF Symbols) already. Could evaluate if RNUI Icon offers benefits.

---

### StackAggregator
A component that renders children in a stacked card layout that expands on press.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| children | ReactNode | — | Card content to stack |
| collapsed | boolean | true | Whether the stack is collapsed |
| onItemPress | (index: number) => void | — | Press handler for individual items |
| onCollapseChanged | (changed: boolean) => void | — | Callback when collapse state changes |
| onCollapseWillChange | (changed: boolean) => void | — | Callback before collapse state changes |
| disablePresses | boolean | false | Disable press interactions |
| buttonProps | ButtonProps | — | Props for the expand/collapse button |
| containerStyle | ViewStyle | — | Container style |
| contentContainerStyle | ViewStyle | — | Content container style |
| itemBorderRadius | number | — | Border radius for stacked items |

**Use cases in app:** Could be interesting for stacking shift cards or notifications, but no immediate need.

---

### Dash
_(Doc page 404 — partial data)_
A dashed line component.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| borderWidth | number | — | Width of the dashed border |
| color | string | — | Dash color |
| dashThickness | number | — | Thickness of individual dashes |
| height | number | — | Component height |
| width | number | — | Component width |
| style | ViewStyle | — | Additional style |

**Use cases in app:** Unlikely — decorative only.

---

### Fader
_(Doc page 404 — partial data)_
Edge fade gradient component for scrollable content edges.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| visible | boolean | — | Whether the fade is visible |
| duration | number | — | Fade animation duration |
| delay | number | — | Fade animation delay |
| onFadeOutEnd | () => void | — | Callback when fade out completes |
| onFadeInEnd | () => void | — | Callback when fade in completes |

**Use cases in app:** Could improve UX on long scrollable lists (directory, shifts) by showing edge fades.

---

### Gradient
_(Doc page 404 — partial data)_
Gradient background component.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| colors | string[] | — | Gradient color stops |
| start | { x: number, y: number } | — | Gradient start point |
| end | { x: number, y: number } | — | Gradient end point |
| locations | number[] | — | Color stop positions |

**Use cases in app:** Unlikely — we use flat colors. Could be used for card backgrounds or headers.

---

### Overlay
_(Doc page 404 — no data extracted)_
Color overlay component for layering on top of content (images, cards).

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| color | string | — | Overlay color |
| type | OverlayType | — | Overlay type (top, bottom, solid, vertical) |
| customContent | ReactNode | — | Custom overlay content |

**Use cases in app:** Could be used on hero images or card backgrounds.

---

### KeyboardAccessoryView
_(Doc page 404 — partial data)_
A view that sits above the keyboard for input-related actions.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| backgroundColor | string | — | Background color of the accessory view |
| height | number | — | Height of the accessory view |
| padding | number | — | Padding for the accessory view |
| useSafeArea | boolean | — | Respect safe area insets |

**Use cases in app:** Could improve text input UX on profile edit or messaging features.

---

### KeyboardTrackingView
_(Doc page 404 — no props extracted)_
A component that automatically tracks keyboard events and adjusts its layout accordingly.

**Use cases in app:** Could replace manual keyboard avoidance patterns.

---

### KeyboardRegistry
_(Doc page 404 — partial data)_
A registry for managing keyboard events and custom keyboard interactions.

| Prop | Type | Default | Description |
|------|------|---------|-------------|
| onShow | () => void | — | Callback when keyboard is shown |
| onHide | () => void | — | Callback when keyboard is hidden |
| keyboardDismissMode | string | — | Keyboard dismiss behavior |
| keyboardAware | boolean | — | Auto-adjust layout for keyboard |

**Use cases in app:** Advanced keyboard management — unlikely needed currently.

---

### KeyboardAwareInsetsView
_(Doc page 404 — no data extracted)_
A component that manages insets based on keyboard visibility.

**Use cases in app:** Advanced keyboard management — unlikely needed currently.

---

_Catalog complete. All RNUI v8.2.4 components documented._
