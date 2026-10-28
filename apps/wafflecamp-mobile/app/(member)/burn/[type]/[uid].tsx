import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button, Text, useTheme } from 'react-native-paper';

export default function RetiredBurnDetail() {
  const theme = useTheme();
  return (
    <View style={[styles.container, { backgroundColor: theme.colors.background }]}>
      <Text variant="headlineSmall">Burn discovery has retired</Text>
      <Text variant="bodyLarge">
        Waffles & House now focuses on camp operations. Your camp plans, shifts and packing list are
        still available. Saved discovery favorites are retained on this device.
      </Text>
      <Button onPress={() => router.replace('/(member)?tab=camp')}>Back to camp</Button>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: 24, justifyContent: 'center', gap: 16 },
});
