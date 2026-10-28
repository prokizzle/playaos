import { View } from 'react-native';
import ChipGroup from '@/components/forms/ChipGroup';
import FieldLabel from '@/components/forms/FieldLabel';
import FormTextInput from '@/components/forms/FormTextInput';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';
import { SHELTER_TYPE_OPTIONS, TICKET_STATUS_OPTIONS } from '@/types/application';

export interface StepCampProps {
  shelterType: string;
  ticketStatus: string;
  shelterMates: string;
  onChange: (field: 'shelterType' | 'ticketStatus' | 'shelterMates', value: string) => void;
}

export default function StepCamp({
  shelterType,
  ticketStatus,
  shelterMates,
  onChange,
}: StepCampProps) {
  const copy = STEP_COPY.camp;
  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <View style={{ gap: 8 }}>
        <FieldLabel label="Shelter type" required />
        <ChipGroup
          options={SHELTER_TYPE_OPTIONS}
          value={shelterType}
          onChange={(v) => onChange('shelterType', v)}
        />
      </View>
      <FormTextInput
        label="Shelter mates"
        value={shelterMates}
        onChangeText={(v) => onChange('shelterMates', v)}
        placeholder="Who are you sharing with?"
      />
      <View style={{ gap: 8 }}>
        <FieldLabel label="Ticket status" required />
        <ChipGroup
          options={TICKET_STATUS_OPTIONS}
          value={ticketStatus}
          onChange={(v) => onChange('ticketStatus', v)}
        />
      </View>
    </StepCard>
  );
}
