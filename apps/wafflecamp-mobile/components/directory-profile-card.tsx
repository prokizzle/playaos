import { useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar, Card, IconButton, TouchableRipple, useTheme } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { profileTextStyles } from '@/constants/profile-text-styles';
import type { MemberProfile } from '@/types/member';

interface DirectoryProfileCardProps {
  profile: MemberProfile;
  /** When true, shows "Directory Preview" header and truncates content. Default: true */
  preview?: boolean;
}

export function DirectoryProfileCard({ profile, preview = true }: DirectoryProfileCardProps) {
  const theme = useTheme();
  const [avatarFullscreen, setAvatarFullscreen] = useState(false);
  const pref = profile.directoryNameDisplay ?? 'playa_name';
  const hasPlaya = !!profile.playaName;
  const hasReal = !!profile.name;

  let displayName: string;
  let subtitle: string | undefined;

  if (pref === 'both' && hasPlaya && hasReal) {
    displayName = profile.playaName!;
    subtitle = profile.name;
  } else if (pref === 'real_name' && hasReal) {
    displayName = profile.name!;
    subtitle = hasPlaya ? profile.playaName : undefined;
  } else {
    displayName = profile.playaName || profile.name || 'Unknown';
    subtitle = hasPlaya && hasReal ? profile.name : undefined;
  }

  const sortedYears = [...(profile.yearsAttended ?? [])].sort((a, b) => b - a);
  const burnCount = sortedYears.length;

  return (
    <Card>
      {preview && <Card.Title title="Directory Preview" subtitle="How others see you" />}
      <Card.Content>
        <View style={styles.headerRow}>
          {profile.profilePhotoUrl ? (
            <TouchableRipple
              borderless
              disabled={preview}
              onPress={() => setAvatarFullscreen(true)}
              style={styles.avatarButton}
            >
              <Avatar.Image size={56} source={{ uri: profile.profilePhotoUrl }} />
            </TouchableRipple>
          ) : (
            <Avatar.Text size={56} label={displayName.charAt(0).toUpperCase()} />
          )}
          <View style={styles.headerContent}>
            <View style={styles.nameRow}>
              <Text
                style={[profileTextStyles.headingSmall, { color: theme.colors.onBackground }]}
                numberOfLines={preview ? 1 : undefined}
              >
                {displayName}
              </Text>
              {burnCount > 0 && (
                <View
                  style={[styles.burnBadge, { backgroundColor: theme.colors.primaryContainer }]}
                >
                  <Text
                    style={[
                      profileTextStyles.badgeSmall,
                      { color: theme.colors.onPrimaryContainer },
                    ]}
                  >
                    {burnCount}
                  </Text>
                </View>
              )}
            </View>
            {subtitle && (
              <Text style={[profileTextStyles.bodySmall, { color: theme.colors.onSurfaceVariant }]}>
                {subtitle}
              </Text>
            )}
          </View>
        </View>

        {/* Location */}
        <View style={styles.locationRow}>
          <IconSymbol name="mappin" size={12} color={theme.colors.onSurfaceVariant} />
          {profile.homeCity ? (
            <Text style={[profileTextStyles.bodySmall, { color: theme.colors.onSurfaceVariant }]}>
              {profile.homeCity}
            </Text>
          ) : (
            <Text
              style={[
                profileTextStyles.bodySmall,
                styles.italic,
                { color: theme.colors.onSurfaceVariant },
              ]}
            >
              No city yet
            </Text>
          )}
        </View>

        {/* Bio */}
        {profile.bio ? (
          <Text
            style={[
              profileTextStyles.bodySmall,
              styles.bioText,
              { color: theme.colors.onSurfaceVariant },
            ]}
            numberOfLines={preview ? 2 : undefined}
          >
            {profile.bio}
          </Text>
        ) : (
          <Text
            style={[
              profileTextStyles.bodySmall,
              styles.italic,
              styles.bioText,
              { color: theme.colors.onSurfaceVariant },
            ]}
          >
            No bio yet
          </Text>
        )}

        {/* Years attended badges */}
        {sortedYears.length > 0 ? (
          <View style={styles.yearsRow}>
            {(preview ? sortedYears.slice(0, 4) : sortedYears).map((year) => (
              <View key={year} style={[styles.yearBadge, { borderColor: theme.colors.outline }]}>
                <Text
                  style={[profileTextStyles.badgeSmall, { color: theme.colors.onSurfaceVariant }]}
                >
                  {year}
                </Text>
              </View>
            ))}
            {preview && sortedYears.length > 4 && (
              <View style={[styles.yearBadge, { backgroundColor: theme.colors.elevation.level1 }]}>
                <Text
                  style={[profileTextStyles.badgeSmall, { color: theme.colors.onSurfaceVariant }]}
                >
                  +{sortedYears.length - 4}
                </Text>
              </View>
            )}
          </View>
        ) : (
          <Text
            style={[
              profileTextStyles.bodySmall,
              styles.italic,
              styles.bioText,
              { color: theme.colors.onSurfaceVariant },
            ]}
          >
            No burns yet
          </Text>
        )}
      </Card.Content>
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
            source={{ uri: profile.profilePhotoUrl }}
            style={styles.fullscreenImage}
            resizeMode="contain"
          />
        </Pressable>
      </Modal>
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
  },
  headerContent: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  burnBadge: {
    borderRadius: 9999,
    paddingHorizontal: 8,
    paddingVertical: 2,
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 8,
  },
  italic: {
    fontStyle: 'italic',
  },
  bioText: {
    marginTop: 8,
  },
  yearsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 4,
    marginTop: 8,
  },
  yearBadge: {
    borderWidth: 1,
    borderColor: 'transparent',
    borderRadius: 9999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  avatarButton: {
    borderRadius: 28,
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
