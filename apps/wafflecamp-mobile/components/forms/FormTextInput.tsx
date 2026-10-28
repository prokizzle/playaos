import { type TextInputProps as PaperTextInputProps, TextInput } from 'react-native-paper';

export type Autofill =
  | 'given-name'
  | 'family-name'
  | 'tel'
  | 'email'
  | 'name'
  | 'address-city'
  | 'birthdate'
  | 'one-time-code';

export interface FormTextInputProps
  extends Omit<PaperTextInputProps, 'autoComplete' | 'textContentType'> {
  autofill?: Autofill;
}

const AUTOFILL_MAP = {
  'given-name': {
    autoComplete: 'name-given',
    textContentType: 'givenName',
    autoCapitalize: 'words',
    autoCorrect: false,
    spellCheck: false,
    importantForAutofill: 'yes',
  },
  'family-name': {
    autoComplete: 'name-family',
    textContentType: 'familyName',
    autoCapitalize: 'words',
    autoCorrect: false,
    spellCheck: false,
    importantForAutofill: 'yes',
  },
  tel: {
    autoComplete: 'tel',
    textContentType: 'telephoneNumber',
    keyboardType: 'phone-pad',
    autoCapitalize: 'none',
    autoCorrect: false,
    spellCheck: false,
    importantForAutofill: 'yes',
  },
  email: {
    autoComplete: 'email',
    textContentType: 'emailAddress',
    keyboardType: 'email-address',
    autoCapitalize: 'none',
    autoCorrect: false,
    spellCheck: false,
    importantForAutofill: 'yes',
  },
  name: {
    autoComplete: 'name',
    textContentType: 'name',
    autoCapitalize: 'words',
    autoCorrect: false,
    spellCheck: false,
    importantForAutofill: 'yes',
  },
  'address-city': {
    autoComplete: 'postal-address-locality',
    textContentType: 'addressCity',
    autoCapitalize: 'words',
    autoCorrect: false,
    spellCheck: false,
    importantForAutofill: 'yes',
  },
  birthdate: {
    autoComplete: 'birthdate-full',
    textContentType: 'birthdate',
    keyboardType: 'numbers-and-punctuation',
    autoCapitalize: 'none',
    autoCorrect: false,
    spellCheck: false,
    importantForAutofill: 'yes',
  },
  'one-time-code': {
    autoComplete: 'sms-otp',
    textContentType: 'oneTimeCode',
    keyboardType: 'number-pad',
    autoCapitalize: 'none',
    autoCorrect: false,
    spellCheck: false,
    importantForAutofill: 'yes',
  },
} as const;

export default function FormTextInput({
  autofill,
  mode = 'outlined',
  ...rest
}: FormTextInputProps) {
  const autofillProps = autofill ? AUTOFILL_MAP[autofill] : {};
  return <TextInput mode={mode} {...autofillProps} {...rest} />;
}
