import DateTimePicker from '@react-native-community/datetimepicker';
import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Button, Chip, Text, TextInput, useTheme } from 'react-native-paper';
import { TRANSPORT_MODES } from '@/constants/transport';
import { useProfile, useUpdateProfile } from '@/hooks/use-profile';
import { getUserErrorMessage } from '@/lib/user-error';
import { useToastStore } from '@/stores/toast-store';

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  const [show, setShow] = useState(false);
  const dateValue = value ? new Date(`${value}T00:00:00`) : new Date();

  const handleChange = useCallback(
    (_event: any, selected?: Date) => {
      setShow(Platform.OS === 'ios');
      if (selected) {
        onChange(selected.toISOString().split('T')[0]);
      }
    },
    [onChange],
  );

  const displayText = value
    ? new Date(`${value}T00:00:00`).toLocaleDateString('en-US', {
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

  return (
    <View>
      <Pressable onPress={() => setShow(true)}>
        <TextInput
          mode="outlined"
          label={label}
          value={displayText}
          editable={false}
          right={<TextInput.Icon icon="calendar" onPress={() => setShow(true)} />}
        />
      </Pressable>
      {show && (
        <DateTimePicker value={dateValue} mode="date" display="default" onChange={handleChange} />
      )}
    </View>
  );
}

interface FormState {
  transportMode: string;
  departureTransportMode: string;
  arrivalDate: string;
  departureDate: string;
  burnerBusArrivalDate: string;
  burnerBusArrivalTime: string;
  burnerBusDepartureDate: string;
  burnerBusDepartureTime: string;
  burnerAirArrivalDate: string;
  burnerAirArrivalTime: string;
  burnerAirDepartureDate: string;
  burnerAirDepartureTime: string;
  privatePlaneArrivalDate: string;
  privatePlaneArrivalTime: string;
  privatePlaneDepartureDate: string;
  privatePlaneDepartureTime: string;
}

export default function TransportScreen() {
  const theme = useTheme();
  const { data: profile, isLoading } = useProfile();
  const updateProfile = useUpdateProfile();

  const [form, setForm] = useState<FormState>({
    transportMode: '',
    departureTransportMode: '',
    arrivalDate: '',
    departureDate: '',
    burnerBusArrivalDate: '',
    burnerBusArrivalTime: '',
    burnerBusDepartureDate: '',
    burnerBusDepartureTime: '',
    burnerAirArrivalDate: '',
    burnerAirArrivalTime: '',
    burnerAirDepartureDate: '',
    burnerAirDepartureTime: '',
    privatePlaneArrivalDate: '',
    privatePlaneArrivalTime: '',
    privatePlaneDepartureDate: '',
    privatePlaneDepartureTime: '',
  });

  useEffect(() => {
    if (profile) {
      setForm({
        transportMode: profile.transportMode ?? '',
        departureTransportMode: profile.departureTransportMode ?? '',
        arrivalDate: profile.arrivalDate ?? '',
        departureDate: profile.departureDate ?? '',
        burnerBusArrivalDate: profile.burnerBusArrivalDate ?? '',
        burnerBusArrivalTime: profile.burnerBusArrivalTime ?? '',
        burnerBusDepartureDate: profile.burnerBusDepartureDate ?? '',
        burnerBusDepartureTime: profile.burnerBusDepartureTime ?? '',
        burnerAirArrivalDate: profile.burnerAirArrivalDate ?? '',
        burnerAirArrivalTime: profile.burnerAirArrivalTime ?? '',
        burnerAirDepartureDate: profile.burnerAirDepartureDate ?? '',
        burnerAirDepartureTime: profile.burnerAirDepartureTime ?? '',
        privatePlaneArrivalDate: profile.privatePlaneArrivalDate ?? '',
        privatePlaneArrivalTime: profile.privatePlaneArrivalTime ?? '',
        privatePlaneDepartureDate: profile.privatePlaneDepartureDate ?? '',
        privatePlaneDepartureTime: profile.privatePlaneDepartureTime ?? '',
      });
    }
  }, [profile]);

  function update<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
  }

  async function handleSave() {
    try {
      await updateProfile.mutateAsync({
        transportMode: form.transportMode,
        departureTransportMode: form.departureTransportMode,
        arrivalDate: form.arrivalDate,
        departureDate: form.departureDate,
        burnerBusArrivalDate: form.burnerBusArrivalDate,
        burnerBusArrivalTime: form.burnerBusArrivalTime,
        burnerBusDepartureDate: form.burnerBusDepartureDate,
        burnerBusDepartureTime: form.burnerBusDepartureTime,
        burnerAirArrivalDate: form.burnerAirArrivalDate,
        burnerAirArrivalTime: form.burnerAirArrivalTime,
        burnerAirDepartureDate: form.burnerAirDepartureDate,
        burnerAirDepartureTime: form.burnerAirDepartureTime,
        privatePlaneArrivalDate: form.privatePlaneArrivalDate,
        privatePlaneArrivalTime: form.privatePlaneArrivalTime,
        privatePlaneDepartureDate: form.privatePlaneDepartureDate,
        privatePlaneDepartureTime: form.privatePlaneDepartureTime,
      });
      useToastStore.getState().showToast('success', 'Transport info saved');
      router.back();
    } catch (e: unknown) {
      useToastStore
        .getState()
        .showToast(
          'error',
          getUserErrorMessage(e, 'transport-save', 'Failed to save. Please try again.'),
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
        {/* Arrival & Departure Dates */}
        <Text variant="titleMedium">Dates</Text>
        <DateField
          label="Arrival Date"
          value={form.arrivalDate}
          onChange={(v) => update('arrivalDate', v)}
        />
        <DateField
          label="Departure Date"
          value={form.departureDate}
          onChange={(v) => update('departureDate', v)}
        />

        {/* Arrival Transport */}
        <Text variant="titleMedium" style={styles.sectionTitle}>
          Arrival Transport
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          How are you getting to the burn?
        </Text>
        <View style={styles.chipWrap}>
          {TRANSPORT_MODES.map((mode) => (
            <Chip
              key={mode.value}
              selected={form.transportMode === mode.value}
              onPress={() => update('transportMode', mode.value)}
              mode={form.transportMode === mode.value ? 'flat' : 'outlined'}
            >
              {mode.label}
            </Chip>
          ))}
        </View>

        {(form.transportMode === 'burner_air' || form.transportMode === 'private_plane') && (
          <Text variant="bodySmall" style={{ color: theme.colors.error }}>
            Air travel to playa requires a minimum dues tier of Supporter ($2,747).
          </Text>
        )}

        {form.transportMode === 'burner_bus' && (
          <View style={[styles.subSection, { borderLeftColor: theme.colors.primary }]}>
            <DateField
              label="Burner Bus Arrival Date"
              value={form.burnerBusArrivalDate}
              onChange={(v) => update('burnerBusArrivalDate', v)}
            />
            <TextInput
              mode="outlined"
              label="Burner Bus Arrival Time"
              value={form.burnerBusArrivalTime}
              onChangeText={(v) => update('burnerBusArrivalTime', v)}
              placeholder="e.g., 2:00 PM"
            />
          </View>
        )}

        {form.transportMode === 'burner_air' && (
          <View style={[styles.subSection, { borderLeftColor: theme.colors.primary }]}>
            <DateField
              label="Flight Arrival Date"
              value={form.burnerAirArrivalDate}
              onChange={(v) => update('burnerAirArrivalDate', v)}
            />
            <TextInput
              mode="outlined"
              label="Flight Arrival Time"
              value={form.burnerAirArrivalTime}
              onChangeText={(v) => update('burnerAirArrivalTime', v)}
              placeholder="e.g., 2:00 PM"
            />
          </View>
        )}

        {form.transportMode === 'private_plane' && (
          <View style={[styles.subSection, { borderLeftColor: theme.colors.primary }]}>
            <DateField
              label="Flight Arrival Date"
              value={form.privatePlaneArrivalDate}
              onChange={(v) => update('privatePlaneArrivalDate', v)}
            />
            <TextInput
              mode="outlined"
              label="Flight Arrival Time"
              value={form.privatePlaneArrivalTime}
              onChangeText={(v) => update('privatePlaneArrivalTime', v)}
              placeholder="e.g., 2:00 PM"
            />
          </View>
        )}

        {/* Departure Transport */}
        <Text variant="titleMedium" style={styles.sectionTitle}>
          Departure Transport
        </Text>
        <Text variant="bodySmall" style={{ color: theme.colors.onSurfaceVariant }}>
          How are you leaving the burn?
        </Text>
        <View style={styles.chipWrap}>
          {TRANSPORT_MODES.map((mode) => (
            <Chip
              key={mode.value}
              selected={form.departureTransportMode === mode.value}
              onPress={() => update('departureTransportMode', mode.value)}
              mode={form.departureTransportMode === mode.value ? 'flat' : 'outlined'}
            >
              {mode.label}
            </Chip>
          ))}
        </View>

        {form.departureTransportMode === 'burner_bus' && (
          <View style={[styles.subSection, { borderLeftColor: theme.colors.primary }]}>
            <DateField
              label="Burner Bus Departure Date"
              value={form.burnerBusDepartureDate}
              onChange={(v) => update('burnerBusDepartureDate', v)}
            />
            <TextInput
              mode="outlined"
              label="Burner Bus Departure Time"
              value={form.burnerBusDepartureTime}
              onChangeText={(v) => update('burnerBusDepartureTime', v)}
              placeholder="e.g., 10:00 AM"
            />
          </View>
        )}

        {form.departureTransportMode === 'burner_air' && (
          <View style={[styles.subSection, { borderLeftColor: theme.colors.primary }]}>
            <DateField
              label="Flight Departure Date"
              value={form.burnerAirDepartureDate}
              onChange={(v) => update('burnerAirDepartureDate', v)}
            />
            <TextInput
              mode="outlined"
              label="Flight Departure Time"
              value={form.burnerAirDepartureTime}
              onChangeText={(v) => update('burnerAirDepartureTime', v)}
              placeholder="e.g., 10:00 AM"
            />
          </View>
        )}

        {form.departureTransportMode === 'private_plane' && (
          <View style={[styles.subSection, { borderLeftColor: theme.colors.primary }]}>
            <DateField
              label="Flight Departure Date"
              value={form.privatePlaneDepartureDate}
              onChange={(v) => update('privatePlaneDepartureDate', v)}
            />
            <TextInput
              mode="outlined"
              label="Flight Departure Time"
              value={form.privatePlaneDepartureTime}
              onChangeText={(v) => update('privatePlaneDepartureTime', v)}
              placeholder="e.g., 10:00 AM"
            />
          </View>
        )}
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
  sectionTitle: { marginTop: 8 },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
  subSection: { borderLeftWidth: 2, paddingLeft: 12, gap: 12 },
  footer: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 24,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  buttonContent: { paddingVertical: 6 },
});
