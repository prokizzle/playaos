import { Stack } from 'expo-router';
import { ErrorBoundary } from '@/components/error-boundary';

export default function ApplicantLayout() {
  return (
    <ErrorBoundary>
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="status" />
        <Stack.Screen name="application" />
      </Stack>
    </ErrorBoundary>
  );
}
