import { router, Stack } from 'expo-router';
import { Appbar } from 'react-native-paper';

export default function CampInfoLayout() {
  return (
    <Stack>
      <Stack.Screen
        name="index"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Camp information" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="emergency-contact"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Emergency Contact" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="attendance"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Attendance" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="transport"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Transport Logistics" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="container-shipping"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Container Shipping" />
            </Appbar.Header>
          ),
        }}
      />
      <Stack.Screen
        name="dietary"
        options={{
          headerShown: true,
          header: () => (
            <Appbar.Header>
              <Appbar.BackAction onPress={() => router.back()} />
              <Appbar.Content title="Dietary Restrictions" />
            </Appbar.Header>
          ),
        }}
      />
    </Stack>
  );
}
