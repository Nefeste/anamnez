// Новый ответ сразу читается. Движется только полоска у его края.
// При повторном просмотре старых строк и при отключённой анимации не рисуем её.
import { useEffect } from 'react';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useLessMotion } from '@/ui/motion';
import { makeStyles } from '@/ui/theme';

export function ArrivalMark() {
  const reduced = useLessMotion();
  const styles = useStyles();
  const t = useSharedValue(0);
  useEffect(() => {
    if (!reduced) t.set(withTiming(1, { duration: 480 }));
  }, [reduced, t]);
  const style = useAnimatedStyle(() => ({ transform: [{ scaleY: 0.45 + 0.55 * t.get() }], opacity: 1 - t.get() }));
  if (reduced) return null;
  return <Animated.View pointerEvents="none" aria-hidden style={[styles.mark, style]} />;
}

const useStyles = makeStyles(t => ({
  mark: { position: 'absolute', left: 0, top: 5, bottom: 5, width: 4, borderRadius: 2, backgroundColor: t.colors.accent },
}));
