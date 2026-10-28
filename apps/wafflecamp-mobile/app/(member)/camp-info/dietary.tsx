import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Button,
  Chip,
  List,
  Switch,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';

const DIETARY_OPTIONS = [
  'Vegetarian',
  'Vegan',
  'Gluten-free',
  'Dairy-free',
  'Nut allergy',
  'Kosher',
  'Halal',
];

const NONE_VALUE = 'None';
const OTHER_PREFIX = 'other:';

export default function DietaryScreen() {
  const theme = useTheme();
  const { data: profile, isLoading } = useProfile();
  const updateProfile = useUpdateProfile();

  const [dietaryRestrictions, setDietaryRestrictions] = useState<string[]>([]);
  const [hasEpipen, setHasEpipen] = useState(false);
  const [otherText, setOtherText] = useState('');
  const [hasNone, setHasNone] = useState(false);

  useEffect(() => {
    if (profile) {
      const restrictions = profile.dietaryRestrictions ?? [];
      const known = restrictions.filter((r) => DIETARY_OPTIONS.includes(r));
      const otherEntries = restrictions
        .filter((r) => r.startsWith(OTHER_PREFIX))
        .map((r) => r.slice(OTHER_PREFIX.length));
      setDietaryRestrictions(known);
      setOtherText(otherEntries.join(', '));
      setHasNone(
        restrictions.includes(NONE_VALUE) ||
          (restrictions.length === 0 && profile.dietaryRestrictions !== undefined),
      );
      setHasEpipen(profile.hasEpipen ?? false);
    }
  }, [profile]);

  function toggleDietary(item: string) {
    if (hasNone) setHasNone(false);
    setDietaryRestrictions((prev) =>
      prev.includes(item) ? prev.filter((d) => d !== item) : [...prev, item],
    );
  }

  function toggleNone() {
    if (!hasNone) {
      setHasNone(true);
      setDietaryRestrictions([]);
      setOtherText('');
    } else {
      setHasNone(false);
    }
  }

  function buildRestrictions(): string[] {
    if (hasNone) return [NONE_VALUE];
    const result = [...dietaryRestrictions];
    const trimmed = otherText.trim();
    if (trimmed) {
      const otherItems = trimmed
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        // Don't store as "other:" if it matches a predefined option
        .filter((s) => !DIETARY_OPTIONS.some((o) => o.toLowerCase() === s.toLowerCase()));
      for (const item of otherItems) {
        result.push(`${OTHER_PREFIX}${item}`);
      }
    }
    return result;
  }

  async function handleSave() {
    try {
      await updateProfile.mutateAsync({
        dietaryRestrictions: buildRestrictions(),
        hasEpipen,
      });
      useToastStore.getState().showToast('success', 'Dietary info saved');
      router.back();
    } catch (e: unknown) {
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(e, 'dietary-save', 'Failed to save. Please try again.'),
        );
    }
  }

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.background }]}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text variant="bodyMedium" style={{ color: theme.colors.onSurfaceVariant }}>
          Select any dietary restrictions so our kitchen team can plan meals accordingly.
        </Text>
        <View style={styles.chipWrap}>
          <Chip selected={hasNone} onPress={toggleNone} mode={hasNone ? 'flat' : 'outlined'}>
            None
          </Chip>
          {DIETARY_OPTIONS.map((option) => (
            <Chip
              key={option}
              selected={!hasNone && dietaryRestrictions.includes(option)}
              onPress={() => toggleDietary(option)}
              mode={!hasNone && dietaryRestrictions.includes(option) ? 'flat' : 'outlined'}
              disabled={hasNone}
            >
              {option}
            </Chip>
          ))}
        </View>
        {!hasNone && (
          <TextInput
            label="Other (comma-separated)"
            value={otherText}
            onChangeText={setOtherText}
            mode="outlined"
            placeholder="e.g. Shellfish, Soy"
          />
        )}
        <List.Item
          title="Has Epipen"
          description="Important for camp safety"
          right={() => <Switch value={hasEpipen} onValueChange={setHasEpipen} />}
        />
      </ScrollView>
      <View
        style={[
          styles.footer,
          {
            backgroundColor: theme.colors.background,
            borderTopColor: theme.colors.outlineVariant,
          },
        ]}
      >
        <Button
          mode="contained"
          onPress={handleSave}
          loading={updateProfile.isPending}
          contentStyle={styles.buttonContent}
        >
          Save
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  content: { padding: 16, gap: 12, paddingBottom: 12 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  buttonContent: { paddingVertical: 6 },
});
