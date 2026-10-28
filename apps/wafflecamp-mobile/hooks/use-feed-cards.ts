import { router } from 'expo-router';
import { openUrl } from '@/lib/browser';
import { isDashboardSectionUnavailable } from '@/lib/dashboard-status';
import { URLS } from '@/lib/urls';
import { useDashboard } from './use-dashboard';
import { useProfile } from './use-profile';

export type FeedCardCategory = 'action' | 'dues' | 'shelter' | 'campinfo' | 'shift' | 'community';

export interface FeedCard {
  id: string;
  category: FeedCardCategory;
  title: string;
  subtitle?: string;
  complete?: boolean;
  unavailable?: boolean;
  /** 0–1 progress value for cards that show a progress bar */
  progress?: number;
  onPress: () => void;
}

export const CATEGORY_COLORS: Record<FeedCardCategory, string> = {
  action: '#ef4444',
  dues: '#3b82f6',
  shelter: '#f2a626',
  campinfo: '#06b6d4',
  shift: '#22c55e',
  community: '#ec4899',
};

export const CATEGORY_LABELS: Record<FeedCardCategory, string> = {
  action: 'Action Needed',
  dues: 'Camp Dues',
  shelter: 'Shelter',
  campinfo: 'Camp Info',
  shift: 'Next Shift',
  community: 'Community',
};

export function useFeedCards() {
  const {
    data: dashData,
    isLoading: dashLoading,
    error: dashError,
    refetch: refetchDashboard,
  } = useDashboard();
  const {
    data: profile,
    isLoading: profileLoading,
    error: profileError,
    refetch: refetchProfile,
  } = useProfile();

  const isLoading = dashLoading || profileLoading;
  const error = dashError || profileError;
  const refetch = () => Promise.allSettled([refetchDashboard(), refetchProfile()]);
  const unavailable = (section: string) =>
    isDashboardSectionUnavailable(dashData, dashError, section);
  const cards: FeedCard[] = [];

  if (dashData) {
    // ─── Documents ────────────────────────────────────────────────
    const docsUnavailable = unavailable('documents');
    const docsComplete = !docsUnavailable && dashData.unsignedDocumentsCount === 0;
    cards.push({
      id: 'documents',
      category: 'action',
      complete: docsComplete,
      unavailable: docsUnavailable,
      title: docsUnavailable
        ? 'Document status unavailable'
        : docsComplete
          ? 'Documents signed'
          : `Sign ${dashData.unsignedDocumentsCount} document${dashData.unsignedDocumentsCount > 1 ? 's' : ''}`,
      subtitle: docsUnavailable
        ? 'Open documents to check or pull to refresh'
        : docsComplete
          ? 'All documents are signed'
          : 'Documents awaiting your signature',
      onPress: () => router.push('/(member)/documents'),
    });

    // ─── Dues ─────────────────────────────────────────────────────
    const duesUnavailable = unavailable('payment');
    const duesComplete = !duesUnavailable && dashData.hasPaidBaseDues;
    cards.push({
      id: 'dues',
      category: 'dues',
      complete: duesComplete,
      unavailable: duesUnavailable,
      title: duesUnavailable
        ? 'Dues status unavailable'
        : duesComplete
          ? 'Camp dues paid'
          : dashData.payment?.remaining != null
            ? `$${dashData.payment.remaining.toFixed(2)} unpaid`
            : 'Check camp dues',
      subtitle: duesUnavailable
        ? 'Open dues to check or pull to refresh'
        : duesComplete
          ? "You're all set"
          : 'Pay camp dues',
      onPress: () => router.push('/(member)/pay-dues'),
    });

    // ─── Shelter ──────────────────────────────────────────────────
    const shelterUnavailable = unavailable('shelter');
    const shelterComplete = !shelterUnavailable && !!dashData.shelter;
    cards.push({
      id: 'shelter',
      category: 'shelter',
      complete: shelterComplete,
      unavailable: shelterUnavailable,
      title: shelterUnavailable
        ? 'Shelter status unavailable'
        : shelterComplete
          ? (dashData.shelter!.name ?? '')
          : 'Set up your shelter',
      subtitle: shelterUnavailable
        ? 'Open shelter to check or pull to refresh'
        : shelterComplete
          ? `${dashData.shelter!.type} shelter`
          : 'Join or create a shelter for camp',
      onPress: () => router.push('/(member)/shelter'),
    });

    // ─── Camp Info (single summary card) ──────────────────────────
    if (profile && !profileError && !unavailable('profile')) {
      const campInfoItems = [
        {
          label: 'Emergency contact',
          done: !!profile.emergencyContactName && !!profile.emergencyContactPhone,
        },
        { label: 'Attendance', done: dashData.profile.isAttendingThisYear },
        { label: 'Transport mode', done: !!profile.transportMode },
        { label: 'Travel dates', done: !!profile.arrivalDate && !!profile.departureDate },
        {
          label: 'Dietary restrictions',
          done: !!profile.dietaryRestrictions && profile.dietaryRestrictions.length > 0,
        },
        { label: 'T-shirt size', done: !!profile.tshirtSize },
        { label: 'Profile photo', done: !!profile.profilePhotoUrl },
      ];
      const campInfoDone = campInfoItems.filter((i) => i.done).length;
      const campInfoTotal = campInfoItems.length;
      const campInfoComplete = campInfoDone === campInfoTotal;
      const remaining = campInfoItems.filter((i) => !i.done);

      cards.push({
        id: 'camp-info',
        category: 'campinfo',
        complete: campInfoComplete,
        progress: campInfoTotal > 0 ? campInfoDone / campInfoTotal : 1,
        title: campInfoComplete
          ? 'Camp info complete'
          : `${campInfoTotal - campInfoDone} item${campInfoTotal - campInfoDone > 1 ? 's' : ''} remaining`,
        subtitle: campInfoComplete
          ? 'All your camp info is up to date'
          : remaining
              .slice(0, 3)
              .map((i) => i.label)
              .join(', ') + (remaining.length > 3 ? ` +${remaining.length - 3} more` : ''),
        onPress: () => {
          router.push('/(member)/camp-info');
        },
      });
    }

    // ─── Shifts ───────────────────────────────────────────────────
    if (unavailable('shifts')) {
      cards.push({
        id: 'shifts-unavailable',
        category: 'shift',
        unavailable: true,
        title: 'Shift information unavailable',
        subtitle: 'Open Plan to check or pull to refresh',
        onPress: () => router.push({ pathname: '/(member)', params: { tab: 'plan' } }),
      });
    } else if (dashData.upcomingShifts.length > 0) {
      const next = dashData.upcomingShifts[0];
      cards.push({
        id: `shift-${next.id}`,
        category: 'shift',
        title: next.type || 'Shift assigned',
        subtitle: `${next.date}, ${next.startTime}`,
        onPress: () => router.push({ pathname: '/(member)', params: { tab: 'plan' } }),
      });
    }
  }

  // ─── Community (always visible) ────────────────────────────────
  cards.push({
    id: 'whatsapp',
    category: 'community',
    title: 'Join Camp WhatsApp',
    subtitle: 'Chat with campmates, share resources, get updates',
    onPress: () => {
      // TODO: fetch whatsapp_invite_url from camp_settings table
      openUrl(URLS.whatsappGroup);
    },
  });

  cards.push({
    id: 'meownual',
    category: 'community',
    title: 'Read the Meownual',
    subtitle: 'Our operations guide — everything you need to know',
    onPress: () => router.push('/(member)/documents'),
  });

  cards.push({
    id: 'packing-list',
    category: 'community',
    title: 'Burning Man Packing List',
    subtitle: 'Essential gear checklist for the playa',
    onPress: () => {
      openUrl(URLS.packingListSpreadsheet);
    },
  });

  // Sort: incomplete first, then complete
  cards.sort((a, b) => {
    return Number(!!a.complete) - Number(!!b.complete);
  });

  return { cards, isLoading, error, refetch };
}
