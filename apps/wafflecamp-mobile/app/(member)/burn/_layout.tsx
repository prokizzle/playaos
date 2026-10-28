import { Stack } from 'expo-router';

export default function BurnLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="[type]/[uid]" />
    </Stack>
  );
}
