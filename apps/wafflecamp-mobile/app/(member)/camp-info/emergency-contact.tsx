import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text, TextInput, useTheme } from 'react-native-paper';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';

export default function EmergencyContactScreen() {
  const theme = useTheme();
  const { data: profile, isLoading } = useProfile();
  const updateProfile = useUpdateProfile();

  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('');
  const [phone, setPhone] = useState('');

  useEffect(() => {
    if (profile) {
      setName(profile.emergencyContactName ?? '');
      setRelationship(profile.emergencyContactRelationship ?? '');
      setPhone(profile.emergencyContactPhone ?? '');
    }
  }, [profile]);

  async function handleSave() {
    try {
      await updateProfile.mutateAsync({
        emergencyContactName: name,
        emergencyContactRelationship: relationship,
        emergencyContactPhone: phone,
      });
      useToastStore.getState().showToast('success', 'Emergency contact saved');
      router.back();
    } catch (e: unknown) {
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(e, 'emergency-contact-save', 'Failed to save. Please try again.'),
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
          Provide an emergency contact who can be reached during the burn if needed.
        </Text>
        <TextInput mode="outlined" label="Name" value={name} onChangeText={setName} />
        <TextInput
          mode="outlined"
          label="Relationship"
          value={relationship}
          onChangeText={setRelationship}
        />
        <TextInput
          mode="outlined"
          label="Phone"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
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
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  buttonContent: { paddingVertical: 6 },
});
