import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, Text, View } from 'react-native';

import { CampHeader } from '@/components/camp-header';
import { StateMessage } from '@/components/state-message';
import { type ApiResult, formatDateRange } from '@/lib/api';
import { appConfig } from '@/lib/env';
import { services } from '@/lib/native';
import type { CampEvent, CampInfo } from '@/lib/schemas';

interface Loaded {
  camp: ApiResult<CampInfo>;
  events: ApiResult<CampEvent[]>;
}

export default function EventsScreen() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!services) return;
    const [camp, events] = await Promise.all([services.api.camp(), services.api.events()]);
    setLoaded({ camp, events });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  if (!appConfig.ok) {
    return (
      <View style={[styles.screen, styles.content]}>
        <CampHeader />
        <StateMessage title="Configure your camp" body={appConfig.problems.join('\n')} />
      </View>
    );
  }
  if (!loaded) return <StateMessage title="Loading events" loading />;

  const tagline = loaded.camp.status === 'ok' ? loaded.camp.data.camp.tagline : null;
  const { events } = loaded;
  return (
    <FlatList
      style={styles.screen}
      contentContainerStyle={styles.content}
      data={events.status === 'ok' ? events.data : []}
      keyExtractor={(event) => event.id}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} />}
      ListHeaderComponent={<CampHeader subtitle={tagline} />}
      ListEmptyComponent={<EventsEmpty result={events} onRetry={refresh} />}
      renderItem={({ item }) => (
        <View style={styles.card}>
          <Text style={styles.eventName}>{item.name}</Text>
          <Text style={styles.eventDates}>{formatDateRange(item.startDate, item.endDate)}</Text>
        </View>
      )}
    />
  );
}

/** Keeps "no events yet" distinct from "could not load events". */
function EventsEmpty({ result, onRetry }: { result: ApiResult<CampEvent[]>; onRetry(): void }) {
  switch (result.status) {
    case 'ok':
      return <StateMessage title="No published events yet" body="Check back soon." />;
    case 'unconfigured':
      return (
        <StateMessage
          title="The camp site is not set up yet"
          body="Its PlayaOS settings are missing."
        />
      );
    case 'unavailable':
      return (
        <StateMessage
          title="Events are unavailable"
          body={result.message}
          action={{ label: 'Try again', onPress: onRetry }}
        />
      );
    default:
      return <StateMessage title="Events are unavailable" />;
  }
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, gap: 12 },
  card: { padding: 16, borderRadius: 12, backgroundColor: '#f4f4f5' },
  eventName: { fontSize: 17, fontWeight: '600' },
  eventDates: { fontSize: 15, color: '#555', marginTop: 4 },
});
