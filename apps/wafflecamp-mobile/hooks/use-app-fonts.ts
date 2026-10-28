import { useFonts } from 'expo-font';
import { useEffect } from 'react';

import { logger } from '@/lib/logger';
import { fontAssets } from '@/lib/paper-fonts';

export function useAppFonts(): boolean {
  const [loaded, error] = useFonts(fontAssets);

  useEffect(() => {
    if (error) {
      logger.captureException(error, { context: 'use-app-fonts' });
    }
  }, [error]);

  return loaded || !!error;
}
