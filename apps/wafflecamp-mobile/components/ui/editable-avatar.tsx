import {
  ActionSheetIOS,
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native';
import { Avatar } from 'react-native-paper';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useRemoveProfilePhoto, useUploadProfilePhoto } from '@/hooks/use-profile-photo';
import { brandColors } from '@/lib/colors';

interface EditableAvatarProps {
  name?: string;
  imageUrl?: string;
  email?: string | null;
  size?: 'lg' | 'xl';
}

export function EditableAvatar({ name, imageUrl, email, size = 'xl' }: EditableAvatarProps) {
  const upload = useUploadProfilePhoto();
  const remove = useRemoveProfilePhoto();
  const isLoading = upload.isPending || remove.isPending;

  function showActionSheet() {
    if (isLoading) return;

    const options = imageUrl
      ? ['Take Photo', 'Choose from Library', 'Remove Photo', 'Cancel']
      : ['Take Photo', 'Choose from Library', 'Cancel'];
    const cancelIndex = options.length - 1;
    const destructiveIndex = imageUrl ? 2 : undefined;

    if (Platform.OS === 'ios') {
      ActionSheetIOS.showActionSheetWithOptions(
        { options, cancelButtonIndex: cancelIndex, destructiveButtonIndex: destructiveIndex },
        (index) => {
          if (index === 0) upload.mutate('camera');
          else if (index === 1) upload.mutate('library');
          else if (imageUrl && index === 2) remove.mutate();
        },
      );
    } else {
      const buttons: Array<{
        text: string;
        onPress?: () => void;
        style?: 'cancel' | 'destructive';
      }> = [
        { text: 'Take Photo', onPress: () => upload.mutate('camera') },
        { text: 'Choose from Library', onPress: () => upload.mutate('library') },
      ];
      if (imageUrl) {
        buttons.push({
          text: 'Remove Photo',
          style: 'destructive',
          onPress: () => remove.mutate(),
        });
      }
      buttons.push({ text: 'Cancel', style: 'cancel' });
      Alert.alert('Change Profile Photo', undefined, buttons);
    }
  }

  const px = size === 'xl' ? 80 : 56;

  return (
    <Pressable
      onPress={showActionSheet}
      accessibilityRole="button"
      accessibilityLabel="Change profile photo"
    >
      <View>
        {imageUrl ? (
          <Avatar.Image size={px} source={{ uri: imageUrl }} />
        ) : (
          <Avatar.Text size={px} label={(name ?? '?').slice(0, 2).toUpperCase()} />
        )}
        {isLoading ? (
          <View style={[styles.badge, { width: px, height: px, borderRadius: px / 2 }]}>
            <ActivityIndicator color="#fff" size="small" />
          </View>
        ) : (
          <View style={styles.cameraIcon}>
            <IconSymbol name="camera.fill" size={14} color="#fff" />
          </View>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  badge: {
    position: 'absolute',
    top: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  cameraIcon: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: brandColors.wafflePrimary,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
});
