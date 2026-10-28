import { Image } from 'expo-image';
import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';

interface AnimatedSplashProps {
  isReady: boolean;
  onFinish: () => void;
}

const MIN_DISPLAY_MS = 1500;

export function AnimatedSplash({ isReady, onFinish }: AnimatedSplashProps) {
  const textOpacity = useSharedValue(0);
  const containerOpacity = useSharedValue(1);

  // Track when the splash first mounted so we can enforce a minimum display time
  const mountedAt = useRef(Date.now());

  // Logo fades in
  useEffect(() => {
    textOpacity.value = withDelay(
      300,
      withTiming(1, { duration: 500, easing: Easing.out(Easing.ease) }),
    );
  }, [textOpacity]);

  // Exit animation — triggered when auth is ready
  useEffect(() => {
    if (!isReady) return;

    const elapsed = Date.now() - mountedAt.current;
    const remaining = Math.max(0, MIN_DISPLAY_MS - elapsed);

    const fadeOut = () => {
      containerOpacity.value = withTiming(0, { duration: 400 }, (finished) => {
        if (finished) {
          runOnJS(onFinish)();
        }
      });
    };

    if (remaining > 0) {
      const timer = setTimeout(fadeOut, remaining);
      return () => clearTimeout(timer);
    } else {
      fadeOut();
    }
  }, [isReady, containerOpacity, onFinish]);

  const textStyle = useAnimatedStyle(() => ({
    opacity: textOpacity.value,
  }));

  const containerStyle = useAnimatedStyle(() => ({
    opacity: containerOpacity.value,
  }));

  return (
    <Animated.View style={[styles.container, containerStyle]}>
      {/* Full-bleed splash image */}
      <Image
        source={require('@/assets/images/camp/waffle-phone.png')}
        style={StyleSheet.absoluteFill}
        contentFit="cover"
      />

      {/* Logo at bottom */}
      <View style={styles.content}>
        <View style={styles.spacer} />
        <Animated.View style={textStyle}>
          <Image
            source={require('@/assets/images/camp/logo.png')}
            style={styles.logo}
            contentFit="contain"
          />
        </Animated.View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    zIndex: 999,
    backgroundColor: '#facc15',
  },
  content: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    paddingBottom: 80,
  },
  spacer: {
    flex: 1,
  },
  logo: {
    width: 220,
    height: 60,
  },
});
