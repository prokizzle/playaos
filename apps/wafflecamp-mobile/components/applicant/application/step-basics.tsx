import { View } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import BirthdayField from '@/components/forms/BirthdayField';
import CityAutocompleteField from '@/components/forms/CityAutocompleteField';
import FormTextInput from '@/components/forms/FormTextInput';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';

export interface StepBasicsProps {
  firstName: string;
  lastName: string;
  phone: string;
  birthday: string;
  homeCity: string;
  email: string;
  onChange: (
    field: 'firstName' | 'lastName' | 'phone' | 'birthday' | 'homeCity',
    value: string,
  ) => void;
}

export default function StepBasics({
  firstName,
  lastName,
  phone,
  birthday,
  homeCity,
  email,
  onChange,
}: StepBasicsProps) {
  const theme = useTheme();
  const copy = STEP_COPY.basics;

  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <FormTextInput
        label="First name"
        autofill="given-name"
        value={firstName}
        onChangeText={(v) => onChange('firstName', v)}
      />
      <FormTextInput
        label="Last name"
        autofill="family-name"
        value={lastName}
        onChangeText={(v) => onChange('lastName', v)}
      />
      <FormTextInput
        label="Phone"
        autofill="tel"
        value={phone}
        onChangeText={(v) => onChange('phone', v)}
        placeholder="(555) 123-4567"
      />
      <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: -4 }}>
        {copy.phoneHelper}
      </Text>
      <BirthdayField value={birthday} onChange={(v) => onChange('birthday', v)} />
      <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: -4 }}>
        {copy.birthdayHelper}
      </Text>
      <CityAutocompleteField
        label="Home city"
        value={homeCity}
        onChange={(v) => onChange('homeCity', v)}
        helperText={copy.cityHelper}
      />
      <View style={{ paddingTop: 4 }}>
        <Text variant="labelMedium" style={{ color: theme.colors.onSurface }}>
          Email
        </Text>
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          {email}
        </Text>
        <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant, marginTop: 2 }}>
          {copy.emailHelper}
        </Text>
      </View>
    </StepCard>
  );
}
