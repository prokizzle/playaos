import { View } from 'react-native';
import { List, Surface, Switch, useTheme } from 'react-native-paper';
import DateGridPicker from '@/components/forms/DateGridPicker';
import FieldLabel from '@/components/forms/FieldLabel';
import MultiChipGroup from '@/components/forms/MultiChipGroup';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';
import {
  BUILD_ARRIVAL_OPTIONS,
  BUILD_SKILLS,
  STRIKE_DEPARTURE_OPTIONS,
  STRIKE_SKILLS,
} from '@/types/application';

export interface StepContributeProps {
  buildAvailable: boolean;
  buildArrival: string;
  buildSkills: string;
  strikeAvailable: boolean;
  strikeDeparture: string;
  strikeHelp: string;
  onChange: (field: string, value: string | boolean) => void;
}

export default function StepContribute({
  buildAvailable,
  buildArrival,
  buildSkills,
  strikeAvailable,
  strikeDeparture,
  strikeHelp,
  onChange,
}: StepContributeProps) {
  const theme = useTheme();
  const copy = STEP_COPY.contribute;
  const buildSkillsArr = MultiChipGroup.parse(buildSkills);
  const strikeSkillsArr = MultiChipGroup.parse(strikeHelp);

  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <List.Item
        title="Available for build week?"
        right={() => (
          <Switch value={buildAvailable} onValueChange={(v) => onChange('buildAvailable', v)} />
        )}
        style={{ paddingHorizontal: 0 }}
      />
      {buildAvailable && (
        <Surface
          style={{
            borderRadius: 12,
            padding: 12,
            gap: 12,
            backgroundColor: theme.colors.surfaceVariant,
          }}
        >
          <View style={{ gap: 8 }}>
            <FieldLabel label="Build arrival date" required />
            <DateGridPicker
              options={BUILD_ARRIVAL_OPTIONS}
              value={buildArrival}
              onChange={(v) => onChange('buildArrival', v)}
              placeholder="Select your arrival date"
            />
          </View>
          <View style={{ gap: 8 }}>
            <FieldLabel label="Build skills" required helperText={copy.buildSkillsHelper} />
            <MultiChipGroup
              options={BUILD_SKILLS}
              value={buildSkillsArr}
              onChange={(next) => onChange('buildSkills', MultiChipGroup.serialize(next))}
            />
          </View>
        </Surface>
      )}
      <List.Item
        title="Available for strike?"
        right={() => (
          <Switch value={strikeAvailable} onValueChange={(v) => onChange('strikeAvailable', v)} />
        )}
        style={{ paddingHorizontal: 0 }}
      />
      {strikeAvailable && (
        <Surface
          style={{
            borderRadius: 12,
            padding: 12,
            gap: 12,
            backgroundColor: theme.colors.surfaceVariant,
          }}
        >
          <View style={{ gap: 8 }}>
            <FieldLabel label="Strike departure date" required />
            <DateGridPicker
              options={STRIKE_DEPARTURE_OPTIONS}
              value={strikeDeparture}
              onChange={(v) => onChange('strikeDeparture', v)}
              placeholder="Select your departure date"
            />
          </View>
          <View style={{ gap: 8 }}>
            <FieldLabel label="Strike skills" required helperText={copy.strikeSkillsHelper} />
            <MultiChipGroup
              options={STRIKE_SKILLS}
              value={strikeSkillsArr}
              onChange={(next) => onChange('strikeHelp', MultiChipGroup.serialize(next))}
            />
          </View>
        </Surface>
      )}
    </StepCard>
  );
}
