import { Image } from 'expo-image';
import { StyleSheet, View } from 'react-native';
import { Button, Text } from 'react-native-paper';

interface UpdateScreenProps {
  onUpdate: () => void;
  onDismiss: () => void;
}

export function UpdateScreen({ onUpdate, onDismiss }: UpdateScreenProps) {
  return (
    <View style={styles.container}>
      <Image
        source={require('@/assets/images/camp/waffle-phone.png')}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
      />

      <View style={styles.content}>
        <View style={styles.spacer} />

        <Image
          source={require('@/assets/images/camp/logo.png')}
          style={styles.logo}
          contentFit="contain"
        />

        <View style={styles.card}>
          <Text variant="titleLarge" style={styles.title}>
            New Update Available
          </Text>
          <Text variant="bodyMedium" style={styles.body}>
            A fresh version of Waffles & House is ready. Restart to get the latest improvements.
          </Text>
          <Button
            mode="contained"
            onPress={onUpdate}
            style={styles.button}
            buttonColor="#000"
            textColor="#facc15"
          >
            Restart Now
          </Button>
          <Button mode="text" onPress={onDismiss} textColor="#000" style={styles.laterButton}>
            Maybe Later
          </Button>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    zIndex: 998,
    backgroundColor: '#facc15',
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 60,
    paddingHorizontal: 24,
  },
  spacer: {
    flex: 1,
  },
  logo: {
    width: 220,
    height: 60,
    marginBottom: 32,
  },
  card: {
    backgroundColor: 'rgba(255,255,255,0.92)',
    borderRadius: 20,
    padding: 24,
    alignItems: 'center',
    width: '100%',
    maxWidth: 340,
  },
  title: {
    color: '#000',
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  body: {
    color: '#333',
    textAlign: 'center',
    marginBottom: 20,
    lineHeight: 20,
  },
  button: {
    borderRadius: 12,
    width: '100%',
    marginBottom: 8,
  },
  laterButton: {
    width: '100%',
  },
});
