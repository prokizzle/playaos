import { debounce } from 'lodash-es';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ActivityIndicator, Text, useTheme } from 'react-native-paper';
import FormTextInput from '@/components/forms/FormTextInput';
import { logger } from '@/lib/logger';
import {
  geocodePlaces,
  MapboxAuthError,
  type MapboxFeature,
  MapboxNetworkError,
} from '@/lib/mapbox';

export interface CityAutocompleteFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  helperText?: string;
}

const DEBOUNCE_MS = 300;

export default function CityAutocompleteField({
  label,
  value,
  onChange,
  helperText,
}: CityAutocompleteFieldProps) {
  const theme = useTheme();
  const [query, setQuery] = useState(value);
  const [features, setFeatures] = useState<MapboxFeature[]>([]);
  const [loading, setLoading] = useState(false);
  const [degraded, setDegraded] = useState(false);
  const requestSeq = useRef(0);
  const onChangeRef = useRef(onChange);
  const degradedRef = useRef(degraded);

  useEffect(() => {
    setQuery(value);
  }, [value]);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    degradedRef.current = degraded;
  }, [degraded]);

  const debouncedQuery = useMemo(
    () =>
      debounce(async (q: string) => {
        const seq = ++requestSeq.current;
        if (q.trim().length < 2) {
          // Drop any in-flight loading state from a prior longer query that's
          // now stale (user deleted back to <2 chars).
          setLoading(false);
          setFeatures([]);
          return;
        }
        // In degraded mode every retry will fail again — skip the API call.
        // User-cleared input (handled above) re-enables Mapbox via setDegraded(false)
        // in the onChangeText handler.
        if (degradedRef.current) {
          return;
        }
        setLoading(true);
        try {
          const res = await geocodePlaces(q);
          if (seq !== requestSeq.current) return;
          setFeatures(res.features.slice(0, 5));
          setDegraded(false);
        } catch (e) {
          if (seq !== requestSeq.current) return;
          if (e instanceof MapboxAuthError) {
            logger.error('Mapbox auth error', { error: e.message });
          } else if (e instanceof MapboxNetworkError) {
            logger.warn('Mapbox network error', { error: e.message });
          } else {
            logger.warn('Mapbox unexpected error', {
              error: e instanceof Error ? e.message : String(e),
            });
          }
          setDegraded(true);
          setFeatures([]);
          // Propagate the in-flight query to parent on degrade entry; subsequent
          // keystrokes propagate via the onChangeText degraded branch.
          onChangeRef.current(q);
        } finally {
          if (seq === requestSeq.current) setLoading(false);
        }
      }, DEBOUNCE_MS),
    [],
  );

  useEffect(() => {
    debouncedQuery(query);
    return () => {
      debouncedQuery.cancel();
    };
  }, [query, debouncedQuery]);

  return (
    <View>
      <FormTextInput
        label={label}
        value={query}
        onChangeText={(t) => {
          // Bump the sequence on every keystroke so any in-flight Mapbox response
          // from a prior longer query gets invalidated at completion time — even
          // if the next debounced fetch never fires (e.g., user keeps typing).
          requestSeq.current++;
          // If user clears the field while degraded, re-enable Mapbox attempts
          // for the next typed input.
          if (degraded && t.length === 0 && query.length > 0) {
            setDegraded(false);
          }
          // In degraded mode, propagate raw input to parent so the field is still usable.
          if (degraded) {
            onChangeRef.current(t);
          }
          setQuery(t);
        }}
        autofill="address-city"
        accessibilityLabel={label}
      />
      {helperText && !degraded && (
        <Text
          variant="labelSmall"
          style={[styles.helper, { color: theme.colors.onSurfaceVariant }]}
        >
          {helperText}
        </Text>
      )}
      {degraded && (
        <Text
          variant="labelSmall"
          style={[styles.helper, { color: theme.colors.onSurfaceVariant }]}
        >
          Type your city
        </Text>
      )}
      {loading && <ActivityIndicator size="small" style={styles.spinner} />}
      {!degraded && features.length > 0 && (
        <View
          style={[
            styles.dropdown,
            {
              backgroundColor: theme.colors.surfaceVariant,
              borderColor: theme.colors.outlineVariant,
            },
          ]}
        >
          {features.map((feat) => (
            <Pressable
              key={feat.place_name}
              onPress={() => {
                debouncedQuery.cancel();
                setQuery(feat.place_name);
                onChangeRef.current(feat.place_name);
                setFeatures([]);
              }}
              style={({ pressed }) => [
                styles.row,
                {
                  backgroundColor: pressed ? theme.colors.primaryContainer : 'transparent',
                },
              ]}
            >
              <Text variant="bodyMedium" style={{ color: theme.colors.onSurface }}>
                {feat.place_name}
              </Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  helper: { marginTop: 4 },
  spinner: { marginTop: 6 },
  dropdown: { marginTop: 4, borderRadius: 8, borderWidth: 1, overflow: 'hidden' },
  row: { padding: 10, gap: 2 },
});
