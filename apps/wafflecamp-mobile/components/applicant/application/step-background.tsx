import { View } from 'react-native';
import ChipGroup from '@/components/forms/ChipGroup';
import FieldLabel from '@/components/forms/FieldLabel';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';
import { HOW_HEARD_OPTIONS } from '@/types/application';

export interface StepBackgroundProps {
  howHeard: string;
  burningManBefore: string;
  onChange: (field: 'howHeard' | 'burningManBefore', value: string) => void;
}

const BM_OPTIONS = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
];

export default function StepBackground({
  howHeard,
  burningManBefore,
  onChange,
}: StepBackgroundProps) {
  const copy = STEP_COPY.background;
  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <View style={{ gap: 8 }}>
        <FieldLabel label="How did you hear about Waffles & House?" required />
        <ChipGroup
          options={HOW_HEARD_OPTIONS}
          value={howHeard}
          onChange={(v) => onChange('howHeard', v)}
        />
      </View>
      <View style={{ gap: 8 }}>
        <FieldLabel label="Have you been to Burning Man before?" required />
        <ChipGroup
          options={BM_OPTIONS}
          value={burningManBefore}
          onChange={(v) => onChange('burningManBefore', v)}
        />
      </View>
    </StepCard>
  );
}
