import { useFocusEffect } from 'expo-router';
import { useCallback, useRef } from 'react';
import { Animated, StyleSheet, View } from 'react-native';

export function PeekingCat() {
  const translateY = useRef(new Animated.Value(40)).current;
  const translateX = useRef(new Animated.Value(20)).current;

  useFocusEffect(
    useCallback(() => {
      translateY.setValue(40);
      translateX.setValue(20);
      let cancelled = false;

      function peekIn(cb?: () => void) {
        Animated.parallel([
          Animated.spring(translateY, {
            toValue: 0,
            damping: 18,
            stiffness: 40,
            useNativeDriver: true,
          }),
          Animated.spring(translateX, {
            toValue: 0,
            damping: 20,
            stiffness: 35,
            useNativeDriver: true,
          }),
        ]).start(() => {
          if (!cancelled) cb?.();
        });
      }

      function hideAway(cb?: () => void) {
        Animated.parallel([
          Animated.spring(translateY, {
            toValue: 40,
            damping: 20,
            stiffness: 50,
            useNativeDriver: true,
          }),
          Animated.spring(translateX, {
            toValue: 20,
            damping: 22,
            stiffness: 45,
            useNativeDriver: true,
          }),
        ]).start(() => {
          if (!cancelled) cb?.();
        });
      }

      function loop() {
        if (cancelled) return;
        peekIn(() => {
          if (cancelled) return;
          // Pause visible for 3s, then hide
          const t1 = setTimeout(() => {
            if (cancelled) return;
            hideAway(() => {
              if (cancelled) return;
              // Pause hidden for 2s, then peek again
              const t2 = setTimeout(() => {
                if (!cancelled) loop();
              }, 2000);
              timers.push(t2);
            });
          }, 3000);
          timers.push(t1);
        });
      }

      const timers: ReturnType<typeof setTimeout>[] = [];
      const start = setTimeout(loop, 800);
      timers.push(start);

      return () => {
        cancelled = true;
        timers.forEach(clearTimeout);
      };
    }, [translateX, translateY]),
  );

  return (
    <View style={styles.peekContainer}>
      <Animated.Image
        source={require('@/assets/images/camp/laser-cat-green.png')}
        style={[styles.peekCat, { transform: [{ translateX }, { translateY }] }]}
        resizeMode="contain"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  peekContainer: {
    width: 80,
    height: 48,
    overflow: 'hidden',
  },
  peekCat: {
    width: 80,
    height: 48,
  },
});
