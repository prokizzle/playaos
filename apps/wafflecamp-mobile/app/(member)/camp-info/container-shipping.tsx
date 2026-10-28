import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Text, TextInput, useTheme } from 'react-native-paper';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';

export default function ContainerShippingScreen() {
  const theme = useTheme();
  const { data: profile, isLoading } = useProfile();
  const updateProfile = useUpdateProfile();

  const [containerService, setContainerService] = useState('');
  const [containerItemCount, setContainerItemCount] = useState('');
  const [containerShippingNotes, setContainerShippingNotes] = useState('');

  useEffect(() => {
    if (profile) {
      setContainerService(profile.containerService ?? '');
      setContainerItemCount(
        profile.containerItemCount != null ? String(profile.containerItemCount) : '',
      );
      setContainerShippingNotes(profile.containerShippingNotes ?? '');
    }
  }, [profile]);

  async function handleSave() {
    try {
      await updateProfile.mutateAsync({
        containerService: containerService,
        containerItemCount: containerItemCount ? parseInt(containerItemCount, 10) : null,
        containerShippingNotes: containerShippingNotes,
      });
      useToastStore.getState().showToast('success', 'Container shipping info saved');
      router.back();
    } catch (e: unknown) {
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(e, 'container-shipping-save', 'Failed to save. Please try again.'),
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
          If you're shipping items to the playa via a container truck service, let us know the
          details below. We can help coordinate transport to get your stuff from the container to
          camp.
        </Text>
        <TextInput
          mode="outlined"
          label="Container Service"
          value={containerService}
          onChangeText={setContainerService}
          placeholder="e.g., Bequipped LA, Camp Logistics SF"
        />
        <TextInput
          mode="outlined"
          label="Number of Items"
          value={containerItemCount}
          onChangeText={setContainerItemCount}
          keyboardType="numeric"
          placeholder="0"
        />
        <TextInput
          mode="outlined"
          label="Item Description"
          value={containerShippingNotes}
          onChangeText={setContainerShippingNotes}
          multiline
          placeholder="e.g., Bike, 2 coolers, camping chair"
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
