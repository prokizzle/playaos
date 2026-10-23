export const EXPO_PUSH_FUNCTION_NAME = "send-expo-notification";

export const getExpoPushFunctionUrl = (supabaseUrl: string): string =>
  `${supabaseUrl}/functions/v1/${EXPO_PUSH_FUNCTION_NAME}`;
