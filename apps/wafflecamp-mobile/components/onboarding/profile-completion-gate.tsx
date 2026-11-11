import { Image } from 'expo-image';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Button, Chip, TextInput, useTheme } from 'react-native-paper';
import { SafeAreaView } from 'react-native-safe-area-context';
import { profileTextStyles } from '@/constants/profile-text-styles';
import { TRANSPORT_MODES } from '@/constants/transport';
import { useUpdateProfile } from '@/hooks/use-profile';
import { signOut } from '@/hooks/use-sign-out';
import { logger } from '@/lib/logger';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';
import type { MemberProfile } from '@/types/member';

const TSHIRT_OPTIONS = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];

const DIETARY_OPTIONS = [
  'Vegetarian',
  'Vegan',
  'Gluten-free',
  'Dairy-free',
  'Nut allergy',
  'Kosher',
  'Halal',
  'None',
];

const FIELD_CONFIG: Record<string, { label: string; section: string }> = {
  name: { label: 'Full Name', section: 'About You' },
  phone: { label: 'Phone Number', section: 'About You' },
  emergencyContactName: { label: 'Emergency Contact Name', section: 'Emergency Contact' },
  emergencyContactPhone: { label: 'Emergency Contact Phone', section: 'Emergency Contact' },
  dietaryRestrictions: { label: 'Dietary Restrictions', section: 'Preferences' },
  tshirtSize: { label: 'T-Shirt Size', section: 'Preferences' },
  transportMode: { label: 'Transportation', section: 'Logistics' },
};

interface ProfileCompletionGateProps {
  missingFields: (keyof MemberProfile)[];
  /** The fields this profile must have; defaults to every field the gate knows. */
  requiredFields?: (keyof MemberProfile)[];
  profile?: MemberProfile;
}

export function ProfileCompletionGate({
  missingFields,
  requiredFields,
  profile,
}: ProfileCompletionGateProps) {
  const theme = useTheme();
  // The gate's profile is the annual read (useOnboardingStatus), so it saves annually too.
  const updateProfile = useUpdateProfile({ scope: 'annual' });
  const totalFields = requiredFields?.length ?? Object.keys(FIELD_CONFIG).length;
  const completedCount = totalFields - missingFields.length;
  const [isSigningOut, setIsSigningOut] = useState(false);

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    try {
      await signOut();
    } catch (err: unknown) {
      logger.captureException(err, { context: 'profile-completion-gate-sign-out' });
    } finally {
      setIsSigningOut(false);
    }
  }

  const [form, setForm] = useState<Record<string, any>>(() => {
    const initial: Record<string, any> = {};
    for (const field of missingFields) {
      if (field === 'dietaryRestrictions') {
        initial[field] = profile?.dietaryRestrictions ?? [];
      } else {
        initial[field] = (profile?.[field] as string) ?? '';
      }
    }
    return initial;
  });

  function update(field: string, value: any) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  function toggleDietary(option: string) {
    setForm((prev) => {
      const current: string[] = prev.dietaryRestrictions || [];
      if (option === 'None') return { ...prev, dietaryRestrictions: ['None'] };
      const filtered = current.filter((d: string) => d !== 'None');
      return {
        ...prev,
        dietaryRestrictions: filtered.includes(option)
          ? filtered.filter((d: string) => d !== option)
          : [...filtered, option],
      };
    });
  }

  async function handleSave() {
    try {
      await updateProfile.mutateAsync(form as Partial<MemberProfile>);
    } catch (e: unknown) {
      logger.captureException(e, { context: 'profile-completion-save' });
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(e, 'profile-completion-save', 'Failed to save profile.'),
        );
    }
  }

  function renderField(field: keyof MemberProfile) {
    const config = FIELD_CONFIG[field];
    if (!config) return null;

    if (field === 'dietaryRestrictions') {
      return (
        <View key={field} style={styles.fieldGap}>
          <Text style={[profileTextStyles.labelSmall, { color: theme.colors.onSurfaceVariant }]}>
            {config.label}
          </Text>
          <View style={styles.chipWrap}>
            {DIETARY_OPTIONS.map((opt) => (
              <Chip
                key={opt}
                selected={(form.dietaryRestrictions || []).includes(opt)}
                onPress={() => toggleDietary(opt)}
                showSelectedOverlay
              >
                {opt}
              </Chip>
            ))}
          </View>
        </View>
      );
    }

    if (field === 'tshirtSize') {
      return (
        <View key={field} style={styles.fieldGap}>
          <Text style={[profileTextStyles.labelSmall, { color: theme.colors.onSurfaceVariant }]}>
            {config.label}
          </Text>
          <View style={styles.chipWrap}>
            {TSHIRT_OPTIONS.map((opt) => (
              <Chip
                key={opt}
                selected={form.tshirtSize === opt}
                onPress={() => update('tshirtSize', opt)}
                showSelectedOverlay
              >
                {opt}
              </Chip>
            ))}
          </View>
        </View>
      );
    }

    if (field === 'transportMode') {
      return (
        <View key={field} style={styles.fieldGap}>
          <Text style={[profileTextStyles.labelSmall, { color: theme.colors.onSurfaceVariant }]}>
            {config.label}
          </Text>
          <View style={styles.chipWrap}>
            {TRANSPORT_MODES.map((opt) => (
              <Chip
                key={opt.value}
                selected={form.transportMode === opt.value}
                onPress={() => update('transportMode', opt.value)}
                showSelectedOverlay
              >
                {opt.label}
              </Chip>
            ))}
          </View>
        </View>
      );
    }

    return (
      <TextInput
        key={field}
        mode="outlined"
        label={config.label}
        value={form[field] || ''}
        onChangeText={(v) => update(field, v)}
        keyboardType={
          field === 'phone' || field === 'emergencyContactPhone' ? 'phone-pad' : 'default'
        }
      />
    );
  }

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: theme.colors.background }]}>
      <ScrollView
        style={styles.flex}
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.header}>
          <Image
            source={require('@/assets/images/camp/waffle-eyes-cat.png')}
            style={{ width: 160, height: 160, marginBottom: 8 }}
            contentFit="contain"
          />
          <Text style={[styles.title, { color: theme.colors.onBackground }]}>
            Complete Your Profile
          </Text>
          <Text
            style={[
              profileTextStyles.bodyMedium,
              styles.subtitle,
              { color: theme.colors.onSurfaceVariant },
            ]}
          >
            {completedCount} of {totalFields} sections complete
          </Text>
        </View>

        <View style={styles.fieldsGap}>{missingFields.map(renderField)}</View>

        <View style={styles.saveWrap}>
          <Button mode="contained" onPress={handleSave} loading={updateProfile.isPending}>
            Save & Continue
          </Button>
          <Button
            mode="text"
            onPress={handleSignOut}
            loading={isSigningOut}
            disabled={isSigningOut}
            textColor={theme.colors.onSurfaceVariant}
          >
            Sign out
          </Button>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingVertical: 48,
  },
  header: {
    alignItems: 'center',
    marginBottom: 24,
  },
  title: {
    fontSize: 34,
    lineHeight: 41,
    fontWeight: '700',
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: 8,
  },
  fieldsGap: {
    gap: 16,
  },
  fieldGap: {
    gap: 4,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  saveWrap: {
    marginTop: 24,
  },
});
