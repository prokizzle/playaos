import { Pressable, StyleSheet, View } from 'react-native';
import { Icon, Text, useTheme } from 'react-native-paper';
import MultiChipGroup from '@/components/forms/MultiChipGroup';
import type { ApplicationDraftRequest } from '@/types/application';
import {
  HOW_HEARD_OPTIONS,
  SHELTER_TYPE_OPTIONS,
  TICKET_STATUS_OPTIONS,
} from '@/types/application';

interface Props {
  formData: Partial<ApplicationDraftRequest>;
  onEditStep: (stepIndex: number) => void;
}

interface Row {
  label: string;
  value: string;
  step: number;
}

export default function ReviewSummary({ formData, onEditStep }: Props) {
  const theme = useTheme();
  const buildSkillsLabel = MultiChipGroup.parse(formData.buildSkills).join(', ');
  const strikeSkillsLabel = MultiChipGroup.parse(formData.strikeHelp).join(', ');
  const story = formData.aboutYourself ?? '';
  const storyPreview = story.length > 80 ? `${story.slice(0, 80)}…` : story || '—';

  const rows: Row[] = [
    {
      label: 'Name',
      value: `${formData.firstName ?? ''} ${formData.lastName ?? ''}`.trim() || '—',
      step: 0,
    },
    { label: 'Phone', value: formData.phone || '—', step: 0 },
    { label: 'Birthday', value: formData.birthday || '—', step: 0 },
    { label: 'Home city', value: formData.homeCity || '—', step: 0 },
    { label: 'Your story', value: storyPreview, step: 1 },
    {
      label: 'How heard',
      value: HOW_HEARD_OPTIONS.find((o) => o.value === formData.howHeard)?.label ?? '—',
      step: 2,
    },
    { label: 'Burning Man before', value: formData.burningManBefore || '—', step: 2 },
    {
      label: 'Shelter type',
      value: SHELTER_TYPE_OPTIONS.find((o) => o.value === formData.shelterType)?.label ?? '—',
      step: 3,
    },
    { label: 'Shelter mates', value: formData.shelterMates || '—', step: 3 },
    {
      label: 'Ticket status',
      value: TICKET_STATUS_OPTIONS.find((o) => o.value === formData.ticketStatus)?.label ?? '—',
      step: 3,
    },
    { label: 'Build week', value: formData.buildAvailable ? 'Yes' : 'No', step: 4 },
    ...(formData.buildAvailable
      ? [
          { label: 'Build arrival', value: formData.buildArrival || '—', step: 4 },
          { label: 'Build skills', value: buildSkillsLabel || '—', step: 4 },
        ]
      : []),
    { label: 'Strike', value: formData.strikeAvailable ? 'Yes' : 'No', step: 4 },
    ...(formData.strikeAvailable
      ? [
          { label: 'Strike departure', value: formData.strikeDeparture || '—', step: 4 },
          { label: 'Strike skills', value: strikeSkillsLabel || '—', step: 4 },
        ]
      : []),
  ];

  return (
    <View style={styles.rows}>
      {rows.map((row) => {
        const rowSlug = row.label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
        return (
          <View
            key={row.label}
            style={[styles.row, { borderBottomColor: theme.colors.outlineVariant }]}
          >
            <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant, flex: 1 }}>
              {row.label}
            </Text>
            <Text
              variant="bodyMedium"
              style={{
                fontWeight: '500',
                color: theme.colors.onSurface,
                flex: 2,
                textAlign: 'right',
              }}
            >
              {row.value}
            </Text>
            <Pressable
              onPress={() => onEditStep(row.step)}
              hitSlop={8}
              style={styles.editBtn}
              testID={`edit-step-${row.step}-${rowSlug}`}
              accessibilityRole="button"
              accessibilityLabel={`Edit ${row.label}`}
            >
              <Icon source="pencil-outline" size={16} color={theme.colors.primary} />
            </Pressable>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  rows: { gap: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: 8,
  },
  editBtn: { padding: 4 },
});
