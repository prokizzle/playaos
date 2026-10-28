import { type JSX, type ReactNode, useState } from 'react';
import { OfflineBanner } from '@/components/offline-banner';
import { PendingChangesDialog } from '@/components/pending-changes-dialog';
import { useOfflineSync } from '@/hooks/use-offline-sync';
import { useAuthStore } from '@/stores/auth-store';

interface OfflineSyncGateProps {
  children: ReactNode;
}

export function OfflineSyncGate({ children }: OfflineSyncGateProps): JSX.Element {
  const userId = useAuthStore((s) => s.session?.user?.id);
  const [reviewing, setReviewing] = useState<string | undefined>(undefined);
  const { isOnline, queuedCount } = useOfflineSync(userId);

  return (
    <>
      {!isOnline || (userId && queuedCount > 0) ? (
        <OfflineBanner
          queuedCount={queuedCount}
          isOnline={isOnline}
          onReview={userId ? () => setReviewing(userId) : undefined}
        />
      ) : null}
      {userId && reviewing === userId ? (
        <PendingChangesDialog isOnline={isOnline} onClose={() => setReviewing(undefined)} />
      ) : null}
      {children}
    </>
  );
}
