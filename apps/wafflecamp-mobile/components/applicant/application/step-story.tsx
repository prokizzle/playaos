import { StyleSheet } from 'react-native';
import { Text, useTheme } from 'react-native-paper';
import FormTextInput from '@/components/forms/FormTextInput';
import StepCard from '@/components/forms/StepCard';
import { STEP_COPY } from '@/lib/content/applicant-copy';

export interface StepStoryProps {
  aboutYourself: string;
  onChange: (field: 'aboutYourself', value: string) => void;
}

export default function StepStory({ aboutYourself, onChange }: StepStoryProps) {
  const theme = useTheme();
  const copy = STEP_COPY.story;
  const len = aboutYourself.trim().length;
  const met = len >= 50;

  return (
    <StepCard icon={copy.icon} title={copy.title} subtitle={copy.subtitle}>
      <FormTextInput
        label="Your story"
        value={aboutYourself}
        onChangeText={(v) => onChange('aboutYourself', v)}
        multiline
        numberOfLines={8}
        placeholder="Share what excites you about the camp..."
        style={styles.textArea}
        contentStyle={styles.textAreaContent}
        textAlignVertical="top"
      />
      <Text
        variant="labelSmall"
        style={{ color: theme.colors.onSurfaceVariant, textAlign: 'right' }}
      >
        {`${len} / 50 characters${met ? ' ✓' : ''}`}
      </Text>
      <Text variant="labelSmall" style={{ color: theme.colors.onSurfaceVariant }}>
        {copy.essayHelper}
      </Text>
    </StepCard>
  );
}

const styles = StyleSheet.create({
  textArea: {
    minHeight: 180,
  },
  textAreaContent: {
    minHeight: 180,
    textAlignVertical: 'top',
  },
});
