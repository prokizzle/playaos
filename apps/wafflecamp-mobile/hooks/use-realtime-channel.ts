import type { RealtimeChannel, RealtimeChannelOptions } from '@supabase/supabase-js';
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { logger } from '@/lib/logger';
import { supabase } from '@/lib/supabase';

type SubscribeCallback = (status: string, err?: Error) => void;
type ChannelSetup = (channel: RealtimeChannel) => RealtimeChannel;

interface UseRealtimeChannelOptions {
  /**
   * Name of the channel to subscribe to. Pass `null` to disable the
   * subscription entirely (no channel is opened and no listeners attach) —
   * used when the caller has no session/role yet.
   */
  channelName: string | null;
  /**
   * Configure the channel's listeners (e.g. .on('broadcast', ...) or .on('postgres_changes', ...)).
   * Receives a fresh channel and should return it after attaching listeners.
   */
  setup: ChannelSetup;
  /**
   * Called with the subscribe status. CHANNEL_ERROR events caused by the app
   * transitioning to the background (socket close code 1001) are suppressed
   * from captureException automatically.
   */
  onStatus?: SubscribeCallback;
  channelOptions?: RealtimeChannelOptions;
}

/**
 * Manages a Supabase Realtime channel with full React Native app-lifecycle
 * awareness. The channel is cleanly removed when the app goes to the
 * background (preventing iOS from force-closing the WebSocket with code 1001
 * and triggering a spurious CHANNEL_ERROR) and re-subscribed when the app
 * returns to the foreground.
 */
export function useRealtimeChannel({
  channelName,
  setup,
  onStatus,
  channelOptions,
}: UseRealtimeChannelOptions) {
  const channelRef = useRef<RealtimeChannel | null>(null);
  const intentionallyClosedChannelsRef = useRef(new WeakSet<RealtimeChannel>());
  // Track whether the app is currently in the background so we can suppress
  // spurious CHANNEL_ERROR captures that are caused by the OS closing the socket.
  const isBackgroundedRef = useRef(false);

  // Intentionally re-run only when channelName changes. setup/onStatus are
  // typically inline callbacks whose identity changes every render; including
  // them would tear down and recreate the channel on every render.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    // Disabled: no session/role resolved yet. Skip subscribing entirely so we
    // don't open a useless WebSocket (which could itself emit CHANNEL_ERROR).
    if (!channelName) return;
    const name = channelName;

    function subscribe() {
      const raw = channelOptions ? supabase.channel(name, channelOptions) : supabase.channel(name);
      const configured = setup(raw);
      configured.subscribe((status, err) => {
        if (status === 'CLOSED' && intentionallyClosedChannelsRef.current.has(configured)) {
          return;
        }
        if (status === 'CHANNEL_ERROR') {
          const isBackgroundClose =
            isBackgroundedRef.current || (err?.message?.includes('socket closed: 1001') ?? false);

          if (isBackgroundClose) {
            // Expected: iOS closed the socket when the app went to the background.
            // Do not capture this as an exception.
            logger.info('Realtime channel closed due to app backgrounding', {
              channelName: name,
              error: err?.message,
            });
            return;
          }
        }
        onStatus?.(status, err);
      });
      channelRef.current = configured;
    }

    function unsubscribe() {
      if (channelRef.current) {
        const channel = channelRef.current;
        intentionallyClosedChannelsRef.current.add(channel);
        supabase.removeChannel(channel);
        channelRef.current = null;
      }
    }

    subscribe();

    const appStateSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') {
        isBackgroundedRef.current = true;
        // Proactively disconnect so iOS doesn't force-close the WebSocket
        // with close code 1001, which would trigger a spurious CHANNEL_ERROR.
        unsubscribe();
      } else if (nextState === 'active') {
        isBackgroundedRef.current = false;
        // Tear down any existing channel before re-subscribing. A channel may
        // still be assigned (e.g. channelName changed while backgrounded) and
        // be stuck in a broken error state; unconditionally removing it and
        // re-subscribing guarantees a healthy connection without leaking the
        // old channel or creating a duplicate.
        unsubscribe();
        subscribe();
      }
    });

    return () => {
      appStateSub.remove();
      unsubscribe();
    };
  }, [channelName]);
}
