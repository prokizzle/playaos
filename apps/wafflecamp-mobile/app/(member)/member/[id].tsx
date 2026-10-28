import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import {
  ActivityIndicator,
  Avatar,
  IconButton,
  Text,
  TouchableRipple,
  useTheme,
} from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { profileTextStyles } from '@/constants/profile-text-styles';
import { useDirectoryMemberDetail } from '@/hooks/use-directory';
import { isUuid } from '@/lib/uuid';

export default function MemberDetailScreen() {
  const theme = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [avatarFullscreen, setAvatarFullscreen] = useState(false);

  const { data: member, isLoading, error, refetch } = useDirectoryMemberDetail(id);

  // The app claims the /member/* deep-link prefix, so a wafflecamp.com path
  // that only exists on the web portal lands here with that segment as `id`.
  // The query is disabled for those, which would otherwise leave the screen
  // spinning forever — say so instead, and report nothing to Sentry.
  if (!isUuid(id)) {
    return (
      <View style={styles.center}>
        <Text
          variant="bodyMedium"
          style={[styles.notFound, { color: theme.colors.onSurfaceVariant }]}
        >
          We couldn’t find that member.
        </Text>
      </View>
    );
  }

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
        context="member-detail"
        fallback="We couldn’t load this member. Please try again."
        onRetry={() => refetch()}
      />
    );
  }
  if (!member) return null;

  const pref = member.directoryNameDisplay ?? 'playa_name';
  const hasPlaya = !!member.playaName;
  const hasReal = !!member.name;

  let displayName: string;
  let subtitle: string | undefined;

  if (pref === 'both' && hasPlaya && hasReal) {
    displayName = member.playaName!;
    subtitle = member.name;
  } else if (pref === 'name' && hasReal) {
    displayName = member.name!;
    subtitle = hasPlaya ? member.playaName : undefined;
  } else {
    displayName = member.playaName || member.name || 'Unknown';
    subtitle = hasPlaya && hasReal ? member.name : undefined;
  }

  const sortedYears = [...(member.yearsAttended ?? [])].sort((a, b) => b - a);

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.background }}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="automatic"
      >
        {/* Photo */}
        <View style={styles.photoSection}>
          {member.profilePhotoUrl ? (
            <TouchableRipple
              borderless
              onPress={() => setAvatarFullscreen(true)}
              style={styles.avatarButton}
            >
              <Avatar.Image size={144} source={{ uri: member.profilePhotoUrl }} />
            </TouchableRipple>
          ) : (
            <Avatar.Text size={144} label={displayName.charAt(0).toUpperCase()} />
          )}
        </View>

        {/* Name */}
        <Text
          style={[
            profileTextStyles.headingLarge,
            styles.name,
            { color: theme.colors.onBackground },
          ]}
        >
          {displayName}
        </Text>
        {subtitle && (
          <Text
            style={[
              profileTextStyles.bodyMedium,
              styles.subtitle,
              { color: theme.colors.onSurfaceVariant },
            ]}
          >
            {subtitle}
          </Text>
        )}

        {/* Burn count badge */}
        {sortedYears.length > 0 && (
          <View style={[styles.burnBadge, { backgroundColor: theme.colors.primaryContainer }]}>
            <Text
              style={[profileTextStyles.badgeSmall, { color: theme.colors.onPrimaryContainer }]}
            >
              {sortedYears.length} burn{sortedYears.length !== 1 ? 's' : ''}
            </Text>
          </View>
        )}

        {/* Location */}
        {member.homeCity ? (
          <View style={styles.locationRow}>
            <IconSymbol name="mappin" size={16} color={theme.colors.onSurfaceVariant} />
            <Text style={[profileTextStyles.bodyMedium, { color: theme.colors.onSurfaceVariant }]}>
              {member.homeCity}
            </Text>
          </View>
        ) : null}

        {/* Bio */}
        {member.bio ? (
          <Text
            style={[
              profileTextStyles.bodyMedium,
              styles.bio,
              { color: theme.colors.onSurfaceVariant },
            ]}
          >
            {member.bio}
          </Text>
        ) : null}

        {/* Years attended */}
        {sortedYears.length > 0 && (
          <View style={styles.section}>
            <Text
              style={[
                profileTextStyles.labelSmall,
                styles.sectionLabel,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              Years Attended
            </Text>
            <View style={styles.yearsRow}>
              {sortedYears.map((year) => (
                <View key={year} style={[styles.yearBadge, { borderColor: theme.colors.outline }]}>
                  <Text
                    style={[profileTextStyles.badgeSmall, { color: theme.colors.onSurfaceVariant }]}
                  >
                    {year}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        )}
      </ScrollView>

      <Modal
        visible={avatarFullscreen}
        transparent
        animationType="fade"
        onRequestClose={() => setAvatarFullscreen(false)}
      >
        <Pressable style={styles.fullscreenOverlay} onPress={() => setAvatarFullscreen(false)}>
          <IconButton
            icon="close"
            iconColor="#fff"
            size={28}
            style={styles.fullscreenClose}
            onPress={() => setAvatarFullscreen(false)}
          />
          <Image
            source={{ uri: member.profilePhotoUrl ?? undefined }}
            style={styles.fullscreenImage}
            resizeMode="contain"
          />
        </Pressable>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 16 },
  notFound: { textAlign: 'center' },
  scrollContent: {
    padding: 24,
    alignItems: 'center',
  },
  photoSection: {
    marginBottom: 20,
  },
  avatarButton: {
    borderRadius: 72,
  },
  name: {
    textAlign: 'center',
  },
  subtitle: {
    textAlign: 'center',
    marginTop: 4,
  },
  burnBadge: {
    borderRadius: 9999,
    paddingHorizontal: 16,
    paddingVertical: 4,
    marginTop: 12,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
  },
  bio: {
    textAlign: 'center',
    marginTop: 16,
    maxWidth: 320,
    lineHeight: 22,
  },
  section: {
    marginTop: 24,
    width: '100%',
    alignItems: 'center',
  },
  sectionLabel: {
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  yearsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    justifyContent: 'center',
  },
  yearBadge: {
    borderWidth: 1,
    borderRadius: 9999,
    paddingHorizontal: 12,
    paddingVertical: 4,
  },
  fullscreenOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullscreenClose: {
    position: 'absolute',
    top: 48,
    right: 16,
    zIndex: 1,
  },
  fullscreenImage: {
    width: '90%',
    height: '70%',
  },
});
