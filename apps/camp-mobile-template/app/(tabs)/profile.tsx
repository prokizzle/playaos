import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { CampHeader } from '@/components/camp-header';
import { StateMessage } from '@/components/state-message';
import type { ApiResult } from '@/lib/api';
import { appConfig } from '@/lib/env';
import { services } from '@/lib/native';
import type { Dashboard, Member } from '@/lib/schemas';
import { useSession } from '@/lib/session';
import { brand } from '@/lib/theme';

export default function ProfileScreen() {
  const session = useSession();

  if (!appConfig.ok) {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <CampHeader />
        <StateMessage title="Configure your camp" body={appConfig.problems.join('\n')} />
      </ScrollView>
    );
  }
  if (session.state === 'loading') return <StateMessage title="Loading" loading />;
  if (session.state === 'signed-out') {
    return (
      <ScrollView contentContainerStyle={styles.content}>
        <CampHeader subtitle="Members sign in with their PlayaOS account." />
        <StateMessage
          title="Sign in"
          body={session.error ?? undefined}
          action={{ label: 'Sign in with PlayaOS', onPress: () => void session.signIn() }}
        />
      </ScrollView>
    );
  }
  return <MemberArea />;
}

function MemberArea() {
  const session = useSession();
  const { expire } = session;
  const [member, setMember] = useState<ApiResult<Member> | null>(null);
  const [dashboard, setDashboard] = useState<ApiResult<Dashboard> | null>(null);
  const [eventId, setEventId] = useState<string | undefined>(undefined);

  const load = useCallback(async () => {
    if (!services) return;
    const me = await services.api.me();
    setMember(me);
    if (me.status === 'signed-out') return expire();
    if (me.status === 'ok') setDashboard(await services.api.dashboard(eventId));
  }, [eventId, expire]);

  useEffect(() => {
    void load();
  }, [load]);

  const signOut = { label: 'Sign out', onPress: () => void session.signOut() };

  if (!member) return <StateMessage title="Loading your profile" loading />;
  if (member.status === 'forbidden') {
    return (
      <StateMessage
        title="Not a member of this camp"
        body={
          member.reason === 'other-camp'
            ? 'This account belongs to a different camp.'
            : 'Your application has not been approved yet.'
        }
        action={signOut}
      />
    );
  }
  if (member.status !== 'ok') {
    const body = member.status === 'unavailable' ? member.message : undefined;
    return (
      <StateMessage
        title="Your profile is unavailable"
        body={body}
        action={{ label: 'Try again', onPress: () => void load() }}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <CampHeader subtitle={member.data.name ?? member.data.email} />
      <DashboardView result={dashboard} onPickEvent={setEventId} />
      <Pressable accessibilityRole="button" onPress={signOut.onPress} style={styles.signOut}>
        <Text style={[styles.signOutLabel, { color: brand.accent }]}>Sign out</Text>
      </Pressable>
    </ScrollView>
  );
}

function DashboardView({
  result,
  onPickEvent,
}: {
  result: ApiResult<Dashboard> | null;
  onPickEvent(id: string): void;
}) {
  if (!result) return <StateMessage title="Loading your dashboard" loading />;
  switch (result.status) {
    case 'ok':
      return <DashboardSummary dashboard={result.data} />;
    case 'event-required':
      return (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Which event?</Text>
          {result.candidates.map((candidate) => (
            <Pressable
              key={candidate.id}
              accessibilityRole="button"
              onPress={() => onPickEvent(candidate.id)}
              style={[styles.chip, { borderColor: brand.accent }]}
            >
              <Text style={styles.chipLabel}>{candidate.name}</Text>
            </Pressable>
          ))}
        </View>
      );
    case 'unavailable':
      return <StateMessage title="Your dashboard is unavailable" body={result.message} />;
    default:
      return <StateMessage title="Your dashboard is unavailable" />;
  }
}

function DashboardSummary({ dashboard }: { dashboard: Dashboard }) {
  const rows: [string, string][] = [
    ['Documents to sign', String(dashboard.pendingDocuments.length)],
    ['Upcoming shifts', String(dashboard.upcomingShiftCount)],
    ['Shelter assigned', dashboard.hasShelterAssignment ? 'Yes' : 'Not yet'],
    ['Upcoming meetings', String(dashboard.upcomingMeetings.length)],
  ];
  return (
    <View style={styles.section}>
      {rows.map(([label, value]) => (
        <View key={label} style={styles.row}>
          <Text style={styles.rowLabel}>{label}</Text>
          <Text style={styles.rowValue}>{value}</Text>
        </View>
      ))}
      {dashboard.importantDates.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Important dates</Text>
          {dashboard.importantDates.map((date) => (
            <Text key={date.id} style={styles.rowLabel}>
              {date.date.slice(0, 10)} · {date.title}
            </Text>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: 20, gap: 12, backgroundColor: '#fff', flexGrow: 1 },
  section: { gap: 8, marginTop: 8 },
  sectionTitle: { fontSize: 17, fontWeight: '600' },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#ddd',
  },
  rowLabel: { fontSize: 15, color: '#333' },
  rowValue: { fontSize: 15, fontWeight: '600' },
  chip: { borderWidth: 1, borderRadius: 10, padding: 12 },
  chipLabel: { fontSize: 15 },
  signOut: { marginTop: 24, alignSelf: 'center', padding: 12 },
  signOutLabel: { fontSize: 16, fontWeight: '600' },
});
