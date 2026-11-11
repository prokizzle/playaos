import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Avatar,
  Button,
  Card,
  Chip,
  Dialog,
  List,
  Portal,
  Switch,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DirectoryProfileCard } from '@/components/directory-profile-card';
import BirthdayField from '@/components/forms/BirthdayField';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { useRemoveProfilePhoto, useUploadProfilePhoto } from '@/hooks/use-profile-photo';
import { validateBirthdayInput } from '@/lib/birthday';
import { getUserErrorMessage } from '@/lib/user-error';
import type { MemberProfile, SocialMedia } from '@/types/member';

const TSHIRT_SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const COOK_CLEAN_OPTIONS = ['Cook', 'Clean', 'Either'];

const currentYear = new Date().getFullYear();
const BURN_YEARS = Array.from({ length: currentYear - 2020 }, (_, i) => ({
  value: String(2021 + i),
  label: String(2021 + i),
}));

const DIRECTORY_DISPLAY_OPTIONS = [
  { value: 'playa_name', label: 'Playa Name' },
  { value: 'name', label: 'Real Name' },
  { value: 'both', label: 'Both' },
];

interface FormState {
  firstName: string;
  lastName: string;
  playaName: string;
  phone: string;
  bio: string;
  homeCity: string;
  birthday: string;
  tshirtSize: string;
  cookOrCleanPreference: string;
  instagram: string;
  twitter: string;
  tiktok: string;
  facebook: string;
  showSocialsInDirectory: boolean;
  directoryNameDisplay: string;
  yearsAttended: number[];
}

function deriveFirstName(profile: MemberProfile): string {
  if (!profile.name) return '';
  const parts = profile.name.trim().split(/\s+/);
  return parts[0] ?? '';
}

function deriveLastName(profile: MemberProfile): string {
  if (!profile.name) return '';
  const parts = profile.name.trim().split(/\s+/);
  return parts.length > 1 ? parts.slice(1).join(' ') : '';
}

function buildFormState(profile: MemberProfile): FormState {
  return {
    firstName: profile.firstName || deriveFirstName(profile),
    lastName: profile.lastName || deriveLastName(profile),
    playaName: profile.playaName ?? '',
    phone: profile.phone ?? '',
    bio: profile.bio ?? '',
    homeCity: profile.homeCity ?? '',
    birthday: profile.birthday ?? '',
    tshirtSize: profile.tshirtSize ?? '',
    cookOrCleanPreference: profile.cookOrCleanPreference ?? '',
    instagram: profile.socialMedia?.instagram ?? '',
    twitter: profile.socialMedia?.twitter ?? '',
    tiktok: profile.socialMedia?.tiktok ?? '',
    facebook: profile.socialMedia?.facebook ?? '',
    showSocialsInDirectory: profile.showSocialsInDirectory ?? false,
    directoryNameDisplay: profile.directoryNameDisplay ?? 'playa_name',
    yearsAttended: profile.yearsAttended ?? [],
  };
}

/**
 * `profileOnly`: the profile was read alone (a year with several events, none picked). Cook or clean
 * is a camp-year answer there, so it is neither shown nor sent (playa-0i3qp.11.4.19).
 */
function formToPayload(form: FormState, profileOnly: boolean): Partial<MemberProfile> {
  const socialMedia: SocialMedia = {};
  if (form.instagram) socialMedia.instagram = form.instagram;
  if (form.twitter) socialMedia.twitter = form.twitter;
  if (form.tiktok) socialMedia.tiktok = form.tiktok;
  if (form.facebook) socialMedia.facebook = form.facebook;

  return {
    firstName: form.firstName,
    lastName: form.lastName,
    playaName: form.playaName,
    phone: form.phone,
    bio: form.bio,
    homeCity: form.homeCity,
    birthday: validateBirthdayInput(form.birthday).value,
    tshirtSize: form.tshirtSize,
    ...(profileOnly ? {} : { cookOrCleanPreference: form.cookOrCleanPreference }),
    socialMedia,
    showSocialsInDirectory: form.showSocialsInDirectory,
    directoryNameDisplay: form.directoryNameDisplay,
    yearsAttended: form.yearsAttended,
  };
}

/** Reusable section card with icon circle header */
function Section({
  icon,
  iconColor,
  iconBg,
  title,
  subtitle,
  children,
}: {
  icon: string;
  iconColor: string;
  iconBg: string;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <Card mode="outlined">
      <Card.Title
        title={title}
        subtitle={subtitle}
        left={(props) => (
          <View style={[styles.iconCircle, { backgroundColor: iconBg }]} {...props}>
            <MaterialCommunityIcons name={icon as any} size={20} color={iconColor} />
          </View>
        )}
      />
      <Card.Content style={styles.cardContentGap}>{children}</Card.Content>
    </Card>
  );
}

/** Chip select row for single or multi-select */
function ChipSelect({
  options,
  value,
  selected,
  onSelect,
  onToggle,
}: {
  options: (string | { value: string; label: string })[];
  value?: string;
  selected?: string[];
  onSelect?: (v: string) => void;
  onToggle?: (v: string) => void;
}) {
  const isMulti = !!onToggle;
  return (
    <View style={styles.chipWrap}>
      {options.map((opt) => {
        const optValue = typeof opt === 'string' ? opt : opt.value;
        const optLabel = typeof opt === 'string' ? opt : opt.label;
        const isSelected = isMulti
          ? (selected ?? []).includes(optValue)
          : (value ?? '').toLowerCase() === optValue.toLowerCase();
        return (
          <Chip
            key={optValue}
            selected={isSelected}
            onPress={() => (isMulti ? onToggle?.(optValue) : onSelect?.(optValue))}
            mode={isSelected ? 'flat' : 'outlined'}
          >
            {optLabel}
          </Chip>
        );
      })}
    </View>
  );
}

export default function EditProfileScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { data: profile, isLoading, error, refetch, dataUpdatedAt } = useProfile();
  const updateProfile = useUpdateProfile();
  const uploadPhoto = useUploadProfilePhoto();
  const removePhoto = useRemoveProfilePhoto();
  const [photoMenuVisible, setPhotoMenuVisible] = useState(false);

  const [form, setForm] = useState<FormState>(buildFormState({} as MemberProfile));

  useEffect(() => {
    if (profile) setForm(buildFormState(profile));
  }, [profile]);

  if (isLoading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" />
      </View>
    );
  }
  if (error) {
    return (
      <QueryErrorState
        error={error}
        context="profile-edit"
        fallback="We couldn’t load your profile. Please try again."
        onRetry={() => refetch()}
      />
    );
  }

  function update<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  // Build a live preview MemberProfile from form state
  const previewProfile: MemberProfile = {
    ...(profile ?? { id: '' }),
    name: [form.firstName, form.lastName].filter(Boolean).join(' ') || undefined,
    firstName: form.firstName,
    lastName: form.lastName,
    playaName: form.playaName,
    homeCity: form.homeCity,
    bio: form.bio,
    directoryNameDisplay: form.directoryNameDisplay,
    yearsAttended: form.yearsAttended,
    socialMedia: {
      instagram: form.instagram,
      twitter: form.twitter,
      tiktok: form.tiktok,
      facebook: form.facebook,
    },
    showSocialsInDirectory: form.showSocialsInDirectory,
  };

  const birthdayValidation = validateBirthdayInput(form.birthday);

  async function handleSave() {
    if (birthdayValidation.error) return;
    try {
      await updateProfile.mutateAsync(formToPayload(form, profile?.profileScope === 'profile'));
      router.back();
    } catch (e: unknown) {
      Alert.alert(
        'Error',
        getUserErrorMessage(e, 'profile-save', 'Failed to save profile. Please try again.'),
      );
    }
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView
        style={styles.flex1}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        {/* Profile Photo */}
        <View style={styles.photoSection}>
          <Pressable onPress={() => setPhotoMenuVisible(true)}>
            {profile?.profilePhotoUrl ? (
              <Avatar.Image size={96} source={{ uri: profile.profilePhotoUrl }} />
            ) : (
              <Avatar.Icon size={96} icon="camera-plus" />
            )}
            {uploadPhoto.isPending && (
              <View style={styles.photoOverlay}>
                <ActivityIndicator color="#fff" />
              </View>
            )}
          </Pressable>
          <Text
            variant="labelMedium"
            style={{ color: theme.colors.primary, marginTop: 8 }}
            onPress={() => setPhotoMenuVisible(true)}
          >
            {profile?.profilePhotoUrl ? 'Change Photo' : 'Add Photo'}
          </Text>
        </View>

        <Portal>
          <Dialog visible={photoMenuVisible} onDismiss={() => setPhotoMenuVisible(false)}>
            <Dialog.Title>Profile Photo</Dialog.Title>
            <Dialog.Content>
              <List.Item
                title="Choose from Library"
                left={(props) => <List.Icon {...props} icon="image" />}
                onPress={() => {
                  setPhotoMenuVisible(false);
                  uploadPhoto.mutate('library');
                }}
              />
              <List.Item
                title="Take Photo"
                left={(props) => <List.Icon {...props} icon="camera" />}
                onPress={() => {
                  setPhotoMenuVisible(false);
                  uploadPhoto.mutate('camera');
                }}
              />
              {profile?.profilePhotoUrl && (
                <List.Item
                  title="Remove Photo"
                  left={(props) => (
                    <List.Icon {...props} icon="delete" color={theme.colors.error} />
                  )}
                  titleStyle={{ color: theme.colors.error }}
                  onPress={() => {
                    setPhotoMenuVisible(false);
                    removePhoto.mutate();
                  }}
                />
              )}
            </Dialog.Content>
            <Dialog.Actions>
              <Button onPress={() => setPhotoMenuVisible(false)}>Cancel</Button>
            </Dialog.Actions>
          </Dialog>
        </Portal>

        {/* Live Directory Preview */}
        <LastUpdatedLabel updatedAt={dataUpdatedAt} />
        <DirectoryProfileCard profile={previewProfile} />

        <Section icon="account-circle" iconColor="#3b82f6" iconBg="#dbeafe" title="About You">
          <TextInput
            mode="outlined"
            label="First Name"
            value={form.firstName}
            onChangeText={(v) => update('firstName', v)}
          />
          <TextInput
            mode="outlined"
            label="Last Name"
            value={form.lastName}
            onChangeText={(v) => update('lastName', v)}
          />
          <TextInput
            mode="outlined"
            label="Playa Name"
            value={form.playaName}
            onChangeText={(v) => update('playaName', v)}
          />
          <TextInput
            mode="outlined"
            label="Bio"
            value={form.bio}
            onChangeText={(v) => update('bio', v)}
            multiline
            numberOfLines={4}
          />
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            A short intro for the camp directory
          </Text>
          <TextInput
            mode="outlined"
            label="Home City"
            value={form.homeCity}
            onChangeText={(v) => update('homeCity', v)}
          />
          <TextInput
            mode="outlined"
            label="Phone"
            value={form.phone}
            onChangeText={(v) => update('phone', v)}
            keyboardType="phone-pad"
          />
          <BirthdayField value={form.birthday} onChange={(v) => update('birthday', v)} />
          {birthdayValidation.error && (
            <Text variant="bodySmall" style={{ color: theme.colors.error }}>
              {birthdayValidation.error}
            </Text>
          )}
        </Section>

        <Section
          icon="account-group"
          iconColor="#8b5cf6"
          iconBg="#ede9fe"
          title="Directory Display"
        >
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            Choose how your name appears in the camp directory.
          </Text>
          <ChipSelect
            options={DIRECTORY_DISPLAY_OPTIONS}
            value={form.directoryNameDisplay}
            onSelect={(v) => update('directoryNameDisplay', v)}
          />
        </Section>

        <Section icon="fire" iconColor="#ef4444" iconBg="#fee2e2" title="Burn History">
          <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
            Select the years you've attended Waffles & House.
          </Text>
          <ChipSelect
            options={BURN_YEARS}
            selected={form.yearsAttended.map(String)}
            onToggle={(v) => {
              const year = Number(v);
              setForm((prev) => ({
                ...prev,
                yearsAttended: prev.yearsAttended.includes(year)
                  ? prev.yearsAttended.filter((y) => y !== year)
                  : [...prev.yearsAttended, year],
              }));
            }}
          />
        </Section>

        <Section icon="star" iconColor="#f59e0b" iconBg="#fef3c7" title="Preferences">
          <Text variant="bodySmall" style={[styles.mbXs, { color: theme.colors.onSurfaceVariant }]}>
            T-Shirt Size
          </Text>
          <ChipSelect
            options={TSHIRT_SIZES}
            value={form.tshirtSize}
            onSelect={(v) => update('tshirtSize', v)}
          />
          {profile?.profileScope === 'profile' ? null : (
            <>
              <Text
                variant="bodySmall"
                style={[styles.mbXs, { color: theme.colors.onSurfaceVariant }]}
              >
                Cook or Clean?
              </Text>
              <ChipSelect
                options={COOK_CLEAN_OPTIONS}
                value={form.cookOrCleanPreference}
                onSelect={(v) => update('cookOrCleanPreference', v)}
              />
            </>
          )}
        </Section>

        <Section
          icon="earth"
          iconColor="#06b6d4"
          iconBg="#cffafe"
          title="Social Media"
          subtitle="Optionally share your socials in the camp directory"
        >
          <TextInput
            mode="outlined"
            label="Instagram"
            value={form.instagram}
            onChangeText={(v) => update('instagram', v)}
            placeholder="username (without @)"
            autoCapitalize="none"
          />
          <TextInput
            mode="outlined"
            label="Twitter / X"
            value={form.twitter}
            onChangeText={(v) => update('twitter', v)}
            placeholder="username (without @)"
            autoCapitalize="none"
          />
          <TextInput
            mode="outlined"
            label="TikTok"
            value={form.tiktok}
            onChangeText={(v) => update('tiktok', v)}
            placeholder="username (without @)"
            autoCapitalize="none"
          />
          <TextInput
            mode="outlined"
            label="Facebook"
            value={form.facebook}
            onChangeText={(v) => update('facebook', v)}
            placeholder="Profile URL or name"
            autoCapitalize="none"
          />
          <List.Item
            title="Show Socials in Directory"
            description="When enabled, other camp members can see your social links"
            right={() => (
              <Switch
                value={form.showSocialsInDirectory}
                onValueChange={(v) => update('showSocialsInDirectory', v)}
              />
            )}
          />
        </Section>
      </ScrollView>

      {/* Sticky save button */}
      <View
        style={[
          styles.stickyFooter,
          {
            backgroundColor: theme.colors.background,
            borderTopColor: theme.colors.outlineVariant,
            paddingBottom: Math.max(insets.bottom, 24),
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
  flex1: {
    flex: 1,
  },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  scrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 12,
  },
  photoSection: {
    alignItems: 'center' as const,
    paddingVertical: 8,
  },
  photoOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.4)',
    borderRadius: 48,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
  },
  cardContentGap: {
    gap: 12,
  },
  stickyFooter: {
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  buttonContent: {
    paddingVertical: 6,
  },
  mbXs: {
    marginBottom: 4,
  },
});
