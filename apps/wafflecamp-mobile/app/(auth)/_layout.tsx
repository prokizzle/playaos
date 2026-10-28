import { Stack } from 'expo-router';

export default function AuthLayout() {
  return (
    <Stack screenOptions={{ headerShown: false }} initialRouteName="welcome">
      <Stack.Screen name="welcome" />
      <Stack.Screen name="sign-in" />
      <Stack.Screen name="otp-verify" options={{ presentation: 'modal' }} />
      <Stack.Screen name="apply-info" />
      <Stack.Screen name="apply-requirements" />
    </Stack>
  );
}
