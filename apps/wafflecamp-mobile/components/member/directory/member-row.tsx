import { router } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Avatar, useTheme } from 'react-native-paper';
import type { DirectoryMember } from '@/types/directory';

function MemberRow({ member }: { member: DirectoryMember }) {
  const theme = useTheme();
  const displayName = member.name || member.playaName || 'Unknown';

  return (
    <Pressable
      onPress={() => router.push({ pathname: '/(member)/member/[id]', params: { id: member.id } })}
      style={[styles.memberRow, { borderBottomColor: theme.colors.outlineVariant }]}
    >
      <View style={styles.mrMd}>
        {member.profilePhotoUrl ? (
          <Avatar.Image size={40} source={{ uri: member.profilePhotoUrl }} />
        ) : (
          <Avatar.Text size={40} label={displayName.charAt(0).toUpperCase()} />
        )}
      </View>
      <View style={styles.flex1}>
        <Text style={[styles.bodyLg, { color: theme.colors.onBackground }, styles.fontMedium]}>
          {displayName}
        </Text>
        {member.email && (
          <Text style={[styles.bodySm, { color: theme.colors.onSurfaceVariant }]}>
            {member.email}
          </Text>
        )}
      </View>
      {member.shelterName && (
        <Text style={[styles.labelSm, { color: theme.colors.onSurfaceVariant }]}>
          {member.shelterName}
        </Text>
      )}
    </Pressable>
  );
}

const MemoizedMemberRow = memo(MemberRow);

export { MemberRow, MemoizedMemberRow };
export default MemoizedMemberRow;

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  bodyLg: {
    fontSize: 17,
    lineHeight: 22,
  },
  bodySm: {
    fontSize: 13,
    lineHeight: 18,
  },
  labelSm: {
    fontSize: 11,
    lineHeight: 13,
    fontWeight: '500',
  },
  fontMedium: {
    fontWeight: '500',
  },
  mrMd: {
    marginRight: 12,
  },
});
