import { router } from 'expo-router';
import { startCase } from 'lodash-es';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { ActivityIndicator, Button, Card, useTheme } from 'react-native-paper';
import { DirectoryProfileCard } from '@/components/directory-profile-card';
import { LastUpdatedLabel } from '@/components/last-updated-label';
import { EditableAvatar } from '@/components/ui/editable-avatar';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { QueryErrorState } from '@/components/ui/query-error-state';
import { profileTextStyles } from '@/constants/profile-text-styles';
import { useProfile } from '@/hooks/use-profile';
import type { CampTheme } from '@/lib/theme/colors';
import { formatFriendlyDate } from '@/lib/utils';
import { useAuthStore } from '@/stores/auth-store';

function SectionHeader({
  icon,
  iconColor,
  iconBg,
  title,
  subtitle,
}: {
  icon: string;
  iconColor: string;
  iconBg: string;
  title: string;
  subtitle?: string;
}) {
  const theme = useTheme();
  return (
    <View style={styles.sectionHeader}>
      <View style={[styles.iconCircle, { backgroundColor: iconBg }]}>
        <IconSymbol size={20} name={icon as any} color={iconColor} />
      </View>
      <View style={styles.flex1}>
        <Text style={[profileTextStyles.headingSmall, { color: theme.colors.onBackground }]}>
          {title}
        </Text>
        {subtitle && (
          <Text style={[profileTextStyles.bodySmall, { color: theme.colors.onSurfaceVariant }]}>
            {subtitle}
          </Text>
        )}
      </View>
    </View>
  );
}

function InfoRow({ label, value, tone }: { label: string; value?: string; tone?: string }) {
  const theme = useTheme<CampTheme>();
  const toneColor =
    tone === 'success'
      ? theme.colors.successText
      : tone === 'muted'
        ? theme.colors.onSurfaceVariant
        : theme.colors.onBackground;
  return (
    <View style={styles.infoRow}>
      <Text
        style={[
          styles.infoLabel,
          profileTextStyles.bodyMedium,
          { color: theme.colors.onSurfaceVariant },
        ]}
      >
        {label}
      </Text>
      {value != null && value !== '' && (
        <Text style={[profileTextStyles.bodyMedium, styles.infoValue, { color: toneColor }]}>
          {value}
        </Text>
      )}
    </View>
  );
}

export function ProfileScreenContent() {
  const theme = useTheme<CampTheme>();
  const campColors = theme.colors;
  const { data: profile, isLoading, error, refetch, dataUpdatedAt } = useProfile();
  const role = useAuthStore((s) => s.role);

  if (isLoading)
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" />
      </View>
    );
  if (error)
    return (
      <QueryErrorState
        error={error}
        context="profile-view"
        fallback="We couldn’t load your profile. Please try again."
        onRetry={() => refetch()}
        retryLabel="Try Again"
      />
    );
  if (!profile) return null;

  const dietaryDisplay = profile.dietaryRestrictions?.length
    ? profile.dietaryRestrictions.map((item) => startCase(item) ?? item).join(', ')
    : undefined;

  const socialMedia = profile.socialMedia;
  const hasSocials =
    !!socialMedia &&
    (socialMedia.instagram || socialMedia.twitter || socialMedia.tiktok || socialMedia.facebook);

  const attendingSubtitle =
    profile.isAttendingThisYear == null
      ? 'Attendance not set yet'
      : profile.isAttendingThisYear
        ? 'Attending this year'
        : 'Not attending';

  const attendingValue =
    profile.isAttendingThisYear == null ? 'Not set' : profile.isAttendingThisYear ? 'Yes' : 'No';

  const arrivalLabel = profile.arrivalDate
    ? formatFriendlyDate(profile.arrivalDate, { withYear: true })
    : undefined;
  const departureLabel = profile.departureDate
    ? formatFriendlyDate(profile.departureDate, { withYear: true })
    : undefined;
  const buildArrivalLabel = profile.buildArrivalDate
    ? formatFriendlyDate(profile.buildArrivalDate, { withYear: true })
    : undefined;

  const adminRolesDisplay = profile.adminRoles?.length
    ? profile.adminRoles.map((item) => startCase(item) ?? item).join(', ')
    : undefined;

  const shiftCapabilitiesDisplay = profile.shiftCapabilities?.length
    ? profile.shiftCapabilities.map((item) => startCase(item) ?? item).join(', ')
    : undefined;

  const hasAdminDetails = !!profile.adminTitle || !!adminRolesDisplay || !!shiftCapabilitiesDisplay;

  return (
    <View style={[styles.wrapper, { backgroundColor: theme.colors.elevation.level1 }]}>
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.scrollContent}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
      >
        {/* Profile Header */}
        <View style={styles.profileHeader}>
          <View style={styles.mbMd}>
            <EditableAvatar
              size="xl"
              imageUrl={profile.profilePhotoUrl}
              email={profile.email}
              name={profile.name}
            />
          </View>
          <Text style={[profileTextStyles.headingLarge, { color: theme.colors.onBackground }]}>
            {profile.name ?? 'Unknown'}
          </Text>
          {profile.playaName && (
            <Text
              style={[
                profileTextStyles.bodyMedium,
                { color: theme.colors.onSurfaceVariant },
                styles.mtXxs,
              ]}
            >
              aka {profile.playaName}
            </Text>
          )}
          {profile.email && (
            <Text
              style={[
                profileTextStyles.bodySmall,
                { color: theme.colors.onSurfaceVariant },
                styles.mtXxs,
              ]}
            >
              {profile.email}
            </Text>
          )}
          <View style={styles.mtMd}>
            <Button mode="outlined" compact onPress={() => router.push('/(member)/profile/edit')}>
              Edit Profile
            </Button>
          </View>
        </View>

        {/* Directory Preview Card */}
        <View style={styles.directoryPreview}>
          <LastUpdatedLabel updatedAt={dataUpdatedAt} />
          <DirectoryProfileCard profile={profile} />
          <Text
            style={[
              profileTextStyles.caption,
              { color: theme.colors.onSurfaceVariant },
              styles.mtXs,
            ]}
          >
            This preview shows how you appear in the camp directory. The detailed profile sections
            below include extra info (like emergency contact and preferences) that is not shown in
            the directory.
          </Text>
        </View>

        {/* About */}
        <Card>
          <Card.Content>
            <SectionHeader
              icon="person.crop.circle"
              iconColor={campColors.onTertiaryContainer}
              iconBg={campColors.tertiaryContainer}
              title="About"
            />
            <InfoRow label="Name" value={profile.name} />
            <InfoRow label="Playa Name" value={profile.playaName} />
            <InfoRow label="Home City" value={profile.homeCity} />
            <InfoRow label="Phone" value={profile.phone} />
            {profile.bio && (
              <View style={styles.pyXs}>
                <Text
                  style={[profileTextStyles.bodyMedium, { color: theme.colors.onSurfaceVariant }]}
                >
                  Bio
                </Text>
                <Text
                  style={[
                    profileTextStyles.bodyMedium,
                    { color: theme.colors.onBackground },
                    styles.mtXxs,
                  ]}
                >
                  {profile.bio}
                </Text>
              </View>
            )}
          </Card.Content>
        </Card>

        {/* Emergency Contact */}
        <Card>
          <Card.Content>
            <SectionHeader
              icon="phone.fill"
              iconColor={campColors.onDangerContainer}
              iconBg={campColors.dangerContainer}
              title="Emergency Contact"
            />
            <InfoRow label="Name" value={profile.emergencyContactName} />
            <InfoRow
              label="Relationship"
              value={
                profile.emergencyContactRelationship
                  ? startCase(profile.emergencyContactRelationship)
                  : undefined
              }
            />
            <InfoRow label="Phone" value={profile.emergencyContactPhone} />
          </Card.Content>
        </Card>

        {/* Camp & Attendance */}
        <Card>
          <Card.Content>
            <SectionHeader
              icon="calendar"
              iconColor={campColors.onSecondaryContainer}
              iconBg={campColors.secondaryContainer}
              title="Camp & Attendance"
              subtitle={attendingSubtitle}
            />
            <InfoRow
              label="Attending This Year"
              value={attendingValue}
              tone={profile.isAttendingThisYear ? 'success' : 'muted'}
            />
            <InfoRow label="Build Week" value={profile.isBuildWeek ? 'Yes' : 'No'} />
            <InfoRow label="Strike" value={profile.isStrike ? 'Yes' : 'No'} />
            <InfoRow label="Arrival" value={arrivalLabel} />
            <InfoRow label="Departure" value={departureLabel} />
            {buildArrivalLabel && <InfoRow label="Build Arrival" value={buildArrivalLabel} />}
            <InfoRow
              label="Transport"
              value={profile.transportMode ? startCase(profile.transportMode) : undefined}
            />
            <Button
              mode="text"
              compact
              style={styles.linkButton}
              contentStyle={styles.linkButtonContent}
              onPress={() => router.push('/(member)/bikes')}
            >
              Manage Bike Rentals
            </Button>
          </Card.Content>
        </Card>

        {/* Preferences */}
        <Card>
          <Card.Content>
            <SectionHeader
              icon="star.fill"
              iconColor={campColors.onPrimaryContainer}
              iconBg={campColors.primaryContainer}
              title="Preferences"
            />
            <InfoRow
              label="T-Shirt Size"
              value={profile.tshirtSize ? startCase(profile.tshirtSize) : undefined}
            />
            <InfoRow
              label="Cook/Clean"
              value={
                profile.cookOrCleanPreference ? startCase(profile.cookOrCleanPreference) : undefined
              }
            />
            <InfoRow label="Bike Rental" value={profile.wantsBikeRental ? 'Yes' : 'No'} />
            <InfoRow label="Has Epipen" value={profile.hasEpipen ? 'Yes' : 'No'} />
            {dietaryDisplay && <InfoRow label="Dietary" value={dietaryDisplay} />}
          </Card.Content>
        </Card>

        {/* Social Media */}
        {hasSocials && (
          <Card>
            <Card.Content>
              <SectionHeader
                icon="globe"
                iconColor={campColors.onTertiaryContainer}
                iconBg={campColors.tertiaryContainer}
                title="Social Media"
              />
              {socialMedia.instagram && (
                <InfoRow label="Instagram" value={`@${socialMedia.instagram}`} />
              )}
              {socialMedia.twitter && <InfoRow label="Twitter" value={`@${socialMedia.twitter}`} />}
              {socialMedia.tiktok && <InfoRow label="TikTok" value={`@${socialMedia.tiktok}`} />}
              {socialMedia.facebook && <InfoRow label="Facebook" value={socialMedia.facebook} />}
            </Card.Content>
          </Card>
        )}

        {role === 'admin' && hasAdminDetails && (
          <Card>
            <Card.Content>
              <SectionHeader
                icon="shield.fill"
                iconColor={campColors.onSecondaryContainer}
                iconBg={campColors.secondaryContainer}
                title="Admin Details"
                subtitle="Your admin roles and capabilities"
              />
              {profile.adminTitle && <InfoRow label="Title" value={profile.adminTitle} />}
              {adminRolesDisplay && <InfoRow label="Roles" value={adminRolesDisplay} />}
              {shiftCapabilitiesDisplay && (
                <InfoRow label="Shift Capabilities" value={shiftCapabilitiesDisplay} />
              )}
            </Card.Content>
          </Card>
        )}
      </ScrollView>

      <Pressable
        style={[styles.settingsGear, { backgroundColor: theme.colors.elevation.level1 }]}
        onPress={() => router.push('/(member)/settings')}
        accessibilityLabel="Settings"
        accessibilityRole="button"
      >
        <IconSymbol name="gearshape.fill" size={22} color={theme.colors.onSurfaceVariant} />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 12,
    paddingBottom: 64,
  },
  settingsGear: {
    position: 'absolute',
    top: 8,
    right: 12,
    padding: 8,
    borderRadius: 9999,
  },
  profileHeader: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  directoryPreview: {
    marginTop: 8,
    marginBottom: 12,
  },
  pyXs: {
    paddingVertical: 4,
  },
  mbMd: {
    marginBottom: 12,
  },
  mtXxs: {
    marginTop: 2,
  },
  mtXs: {
    marginTop: 4,
  },
  mtMd: {
    marginTop: 12,
  },
  linkButton: {
    alignSelf: 'flex-start',
    marginTop: 4,
  },
  linkButtonContent: {
    paddingHorizontal: 0,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 12,
  },
  iconCircle: {
    width: 40,
    height: 40,
    borderRadius: 9999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex1: { flex: 1 },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
  },
  infoLabel: {
    flex: 1,
  },
  infoValue: {
    fontWeight: '500',
  },
});
