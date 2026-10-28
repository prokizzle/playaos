import { MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import {
  Button,
  Card,
  Chip,
  HelperText,
  List,
  Switch,
  Text,
  TextInput,
  useTheme,
} from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCreateShelter, useGenerateShelterName } from '@/hooks/use-shelter';
import {
  EMPTY_SHELTER_FORM,
  parseIntSafe,
  type ShelterFormValues,
  validateShelterForm,
} from '@/lib/shelter-validation';
import { useAuthStore } from '@/stores/auth-store';
import type { CreateShelterRequest, ShelterType } from '@/types/shelter';
import {
  isDimensionedType,
  isRvType,
  SHELTER_TYPE_OPTIONS,
  VALID_RV_AMPERAGES,
} from '@/types/shelter';

interface FormState extends ShelterFormValues {
  name: string;
  needsPower: boolean;
  needsPumping: boolean;
  shelterDescription: string;
}

const INITIAL_FORM: FormState = {
  ...EMPTY_SHELTER_FORM,
  maxOccupants: '1',
  name: '',
  needsPower: false,
  needsPumping: false,
  shelterDescription: '',
};

function getOptionValue(opt: string | { value: string; label: string }): string {
  return typeof opt === 'string' ? opt : opt.value;
}
function getOptionLabel(opt: string | { value: string; label: string }): string {
  return typeof opt === 'string' ? opt : opt.label;
}

export default function CreateShelterScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const createShelter = useCreateShelter();
  const generateName = useGenerateShelterName();
  const profile = useAuthStore((s) => s.session?.user?.user_metadata);

  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  // Errors stay hidden until a field is touched or the user tries to submit,
  // so the form doesn't greet the user in red.
  const [touched, setTouched] = useState<Partial<Record<keyof FormState, boolean>>>({});
  const [submitAttempted, setSubmitAttempted] = useState(false);

  const errors = useMemo(() => validateShelterForm(form), [form]);
  const isValid = Object.keys(errors).length === 0;

  function update<K extends keyof FormState>(field: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [field]: value }));
    setTouched((prev) => ({ ...prev, [field]: true }));
  }

  /** Error text for a field, or undefined while it should stay hidden. */
  function errorFor(field: keyof ShelterFormValues): string | undefined {
    if (!submitAttempted && !touched[field]) return undefined;
    return errors[field];
  }

  async function handleGenerateName() {
    if (!form.shelterType) return;
    try {
      const result = await generateName.mutateAsync({
        shelterType: form.shelterType as ShelterType,
        firstName: profile?.first_name || profile?.name?.split(' ')[0] || 'Camper',
      });
      update('name', result.name);
    } catch {
      // Error handled in hook
    }
  }

  async function handleSubmit() {
    setSubmitAttempted(true);
    if (!isValid || !form.shelterType) return;

    const payload: CreateShelterRequest = {
      shelterType: form.shelterType,
      maxOccupants: parseIntSafe(form.maxOccupants) ?? 1,
      ...(form.name ? { name: form.name } : {}),
      ...(form.shelterDescription ? { shelterDescription: form.shelterDescription } : {}),
      ...(form.needsPower ? { needsPower: true } : {}),
      ...(form.needsPumping ? { needsPumping: true } : {}),
    };

    // RV fields
    if (isRvType(form.shelterType)) {
      if (form.rvLengthFt) payload.rvLengthFt = parseIntSafe(form.rvLengthFt);
      payload.rvAmperage = parseIntSafe(form.rvAmperage);
    }

    // Dimension fields — the server requires all three for these shelter types.
    if (isDimensionedType(form.shelterType)) {
      payload.shelterLengthFt = parseIntSafe(form.shelterLengthFt);
      payload.shelterWidthFt = parseIntSafe(form.shelterWidthFt);
      payload.shelterHeightFt = parseIntSafe(form.shelterHeightFt);
    }

    try {
      await createShelter.mutateAsync(payload);
      router.back();
    } catch {
      // Error toast handled by useCreateShelter hook's onError
    }
  }

  const showRvFields = form.shelterType !== '' && isRvType(form.shelterType);
  const showDimensionFields = form.shelterType !== '' && isDimensionedType(form.shelterType);
  const descriptionRequired = form.shelterType === 'other';

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView
        style={styles.flex1}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
      >
        {/* Shelter Type */}
        <Card mode="outlined">
          <Card.Title
            title="Shelter Type"
            subtitle="What kind of shelter are you bringing?"
            left={(props) => (
              <View
                style={[styles.iconCircle, { backgroundColor: theme.colors.tertiaryContainer }]}
                {...props}
              >
                <MaterialCommunityIcons name="home" size={20} color={theme.colors.tertiary} />
              </View>
            )}
          />
          <Card.Content>
            <View style={styles.chipWrap}>
              {SHELTER_TYPE_OPTIONS.map((opt) => {
                const optValue = getOptionValue(opt);
                const optLabel = getOptionLabel(opt);
                const selected = form.shelterType === optValue;
                return (
                  <Chip
                    key={optValue}
                    selected={selected}
                    onPress={() => update('shelterType', optValue as ShelterType)}
                    mode={selected ? 'flat' : 'outlined'}
                  >
                    {optLabel}
                  </Chip>
                );
              })}
            </View>
            <HelperText type="error" visible={!!errorFor('shelterType')}>
              {errorFor('shelterType')}
            </HelperText>
          </Card.Content>
        </Card>

        {/* Name */}
        <Card mode="outlined">
          <Card.Title
            title="Shelter Name"
            subtitle="Give your shelter a fun name (optional)"
            left={(props) => (
              <View
                style={[styles.iconCircle, { backgroundColor: theme.colors.secondaryContainer }]}
                {...props}
              >
                <MaterialCommunityIcons name="tag" size={20} color={theme.colors.secondary} />
              </View>
            )}
          />
          <Card.Content style={styles.cardContentGap}>
            <TextInput
              mode="outlined"
              label="Name"
              value={form.name}
              onChangeText={(v) => update('name', v)}
              placeholder="e.g., Casa de Waffles"
            />
            <Button
              mode="outlined"
              compact
              onPress={handleGenerateName}
              loading={generateName.isPending}
              disabled={!form.shelterType}
            >
              {generateName.isPending ? 'Generating...' : 'Generate Name'}
            </Button>
          </Card.Content>
        </Card>

        {/* Occupants */}
        <Card mode="outlined">
          <Card.Title
            title="Capacity"
            left={(props) => (
              <View
                style={[styles.iconCircle, { backgroundColor: theme.colors.primaryContainer }]}
                {...props}
              >
                <MaterialCommunityIcons
                  name="account-group"
                  size={20}
                  color={theme.colors.primary}
                />
              </View>
            )}
          />
          <Card.Content>
            <TextInput
              mode="outlined"
              label="Max Occupants"
              value={form.maxOccupants}
              onChangeText={(v) => update('maxOccupants', v)}
              keyboardType="numeric"
              placeholder="1"
              error={!!errorFor('maxOccupants')}
            />
            <HelperText type="error" visible={!!errorFor('maxOccupants')}>
              {errorFor('maxOccupants')}
            </HelperText>
          </Card.Content>
        </Card>

        {/* RV-specific fields */}
        {showRvFields && (
          <Card mode="outlined">
            <Card.Title
              title="RV Details"
              left={(props) => (
                <View
                  style={[styles.iconCircle, { backgroundColor: theme.colors.surfaceVariant }]}
                  {...props}
                >
                  <MaterialCommunityIcons
                    name="car"
                    size={20}
                    color={theme.colors.onSurfaceVariant}
                  />
                </View>
              )}
            />
            <Card.Content style={styles.cardContentGap}>
              <View>
                <TextInput
                  mode="outlined"
                  label="RV Length (ft)"
                  value={form.rvLengthFt}
                  onChangeText={(v) => update('rvLengthFt', v)}
                  keyboardType="numeric"
                  placeholder="e.g., 30"
                  error={!!errorFor('rvLengthFt')}
                />
                <HelperText type="error" visible={!!errorFor('rvLengthFt')}>
                  {errorFor('rvLengthFt')}
                </HelperText>
              </View>
              <View>
                <Text variant="bodyLarge">Amperage *</Text>
                <View style={styles.chipWrap}>
                  {VALID_RV_AMPERAGES.map((amps) => {
                    const value = String(amps);
                    const selected = form.rvAmperage === value;
                    return (
                      <Chip
                        key={amps}
                        selected={selected}
                        onPress={() => update('rvAmperage', value)}
                        mode={selected ? 'flat' : 'outlined'}
                      >
                        {`${amps} amp`}
                      </Chip>
                    );
                  })}
                </View>
                <HelperText type="error" visible={!!errorFor('rvAmperage')}>
                  {errorFor('rvAmperage')}
                </HelperText>
              </View>
              <List.Item
                title="Needs Power"
                right={() => (
                  <Switch value={form.needsPower} onValueChange={(v) => update('needsPower', v)} />
                )}
              />
              <List.Item
                title="Needs Pumping"
                right={() => (
                  <Switch
                    value={form.needsPumping}
                    onValueChange={(v) => update('needsPumping', v)}
                  />
                )}
              />
            </Card.Content>
          </Card>
        )}

        {/* Dimension fields */}
        {showDimensionFields && (
          <Card mode="outlined">
            <Card.Title
              title="Dimensions"
              left={(props) => (
                <View
                  style={[styles.iconCircle, { backgroundColor: theme.colors.tertiaryContainer }]}
                  {...props}
                >
                  <MaterialCommunityIcons name="ruler" size={20} color={theme.colors.tertiary} />
                </View>
              )}
            />
            <Card.Content style={styles.cardContentGap}>
              <View>
                <TextInput
                  mode="outlined"
                  label="Length (ft) *"
                  value={form.shelterLengthFt}
                  onChangeText={(v) => update('shelterLengthFt', v)}
                  keyboardType="numeric"
                  placeholder="e.g., 10"
                  error={!!errorFor('shelterLengthFt')}
                />
                <HelperText type="error" visible={!!errorFor('shelterLengthFt')}>
                  {errorFor('shelterLengthFt')}
                </HelperText>
              </View>
              <View>
                <TextInput
                  mode="outlined"
                  label="Width (ft) *"
                  value={form.shelterWidthFt}
                  onChangeText={(v) => update('shelterWidthFt', v)}
                  keyboardType="numeric"
                  placeholder="e.g., 10"
                  error={!!errorFor('shelterWidthFt')}
                />
                <HelperText type="error" visible={!!errorFor('shelterWidthFt')}>
                  {errorFor('shelterWidthFt')}
                </HelperText>
              </View>
              <View>
                <TextInput
                  mode="outlined"
                  label="Height (ft) *"
                  value={form.shelterHeightFt}
                  onChangeText={(v) => update('shelterHeightFt', v)}
                  keyboardType="numeric"
                  placeholder="e.g., 8"
                  error={!!errorFor('shelterHeightFt')}
                />
                <HelperText type="error" visible={!!errorFor('shelterHeightFt')}>
                  {errorFor('shelterHeightFt')}
                </HelperText>
              </View>
            </Card.Content>
          </Card>
        )}

        {/* Description */}
        <Card mode="outlined">
          <Card.Title
            title="Description"
            subtitle={descriptionRequired ? 'Required for "Other" shelters' : undefined}
            left={(props) => (
              <View
                style={[styles.iconCircle, { backgroundColor: theme.colors.surfaceVariant }]}
                {...props}
              >
                <MaterialCommunityIcons
                  name="text"
                  size={20}
                  color={theme.colors.onSurfaceVariant}
                />
              </View>
            )}
          />
          <Card.Content>
            <TextInput
              mode="outlined"
              label={descriptionRequired ? 'Description *' : 'Description'}
              value={form.shelterDescription}
              onChangeText={(v) => update('shelterDescription', v)}
              multiline
              numberOfLines={3}
              placeholder={
                descriptionRequired
                  ? 'Describe your shelter'
                  : 'Any additional details about your shelter'
              }
              error={!!errorFor('shelterDescription')}
            />
            <HelperText type="error" visible={!!errorFor('shelterDescription')}>
              {errorFor('shelterDescription')}
            </HelperText>
          </Card.Content>
        </Card>
      </ScrollView>

      {/* Sticky submit button */}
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
          onPress={handleSubmit}
          loading={createShelter.isPending}
          disabled={createShelter.isPending || (submitAttempted && !isValid)}
          contentStyle={styles.buttonContent}
        >
          Create Shelter
        </Button>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  flex1: { flex: 1 },
  scrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 12,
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
});
