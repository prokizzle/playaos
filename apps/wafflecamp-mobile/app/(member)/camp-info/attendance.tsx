import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, List, Switch, Text, useTheme } from 'react-native-paper';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';

export default function AttendanceScreen() {
  const theme = useTheme();
  const { data: profile, isLoading } = useProfile();
  const updateProfile = useUpdateProfile();

  const [isAttending, setIsAttending] = useState(false);
  const [isBuildWeek, setIsBuildWeek] = useState(false);
  const [isStrike, setIsStrike] = useState(false);

  useEffect(() => {
    if (profile) {
      setIsAttending(
        profile.attendanceResponse === 'attending' || profile.isAttendingThisYear === true,
      );
      setIsBuildWeek(profile.isBuildWeek ?? false);
      setIsStrike(profile.isStrike ?? false);
    }
  }, [profile]);

  async function handleSave() {
    try {
      await updateProfile.mutateAsync({
        attendanceResponse: isAttending ? 'attending' : 'not_attending',
        isBuildWeek: isBuildWeek,
        isStrike: isStrike,
      });
      useToastStore.getState().showToast('success', 'Attendance saved');
      router.back();
    } catch (e: unknown) {
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(e, 'attendance-save', 'Failed to save. Please try again.'),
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
          Let us know if you're coming to the playa this year and whether you can help with build
          week or strike.
        </Text>
        <List.Item
          title="Attending This Year"
          right={() => <Switch value={isAttending} onValueChange={setIsAttending} />}
        />
        <List.Item
          title="Build Week"
          description="Arriving early to help build camp"
          right={() => <Switch value={isBuildWeek} onValueChange={setIsBuildWeek} />}
        />
        <List.Item
          title="Strike"
          description="Staying late to help tear down"
          right={() => <Switch value={isStrike} onValueChange={setIsStrike} />}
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
  content: { padding: 16, gap: 4, paddingBottom: 12 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  buttonContent: { paddingVertical: 6 },
});
