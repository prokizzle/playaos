import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { router, Stack } from 'expo-router';
import { Pressable } from 'react-native';

export default function ShelterLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: true,
        headerBlurEffect: 'systemMaterial',
        headerTransparent: true,
        headerLeft: ({ tintColor }) => (
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            accessibilityLabel="Go back"
            accessibilityRole="button"
          >
            <MaterialCommunityIcons name="arrow-left" size={24} color={tintColor} />
          </Pressable>
        ),
      }}
    >
      <Stack.Screen name="index" options={{ title: 'Shelter' }} />
      <Stack.Screen name="create" options={{ title: 'Create Shelter' }} />
      <Stack.Screen name="invite" options={{ title: 'Invite Members' }} />
    </Stack>
  );
}
