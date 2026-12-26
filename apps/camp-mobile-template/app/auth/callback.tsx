import { Redirect } from 'expo-router';

// The OAuth redirect (<scheme>://auth/callback) is consumed by openAuthSessionAsync in lib/auth.ts.
// If the OS also hands the link to the router, land on the profile tab, which shows the result.
export default function AuthCallback() {
  return <Redirect href="/profile" />;
}
