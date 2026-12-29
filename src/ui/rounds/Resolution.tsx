import { useEffect, useRef } from 'react';
import Animated, { Easing, useAnimatedStyle, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { play } from '@/audio/sounds';
import { useLessMotion, useReduceMotion } from '@/ui/motion';
import { makeStyles } from '@/ui/theme';

/** Только после проверки. При открытии сохранённого результата ничего не играем. */
export function playResult(correct: boolean | undefined) {
  play(correct === true ? 'ready' : correct === false ? 'stamp' : 'page');
}

/** Числа и кнопки доступны сразу. Слева направо проявляется готовый график,
 * у всех строк одни часы. Изменение порядка при сравнении запускает их заново. */
export function useSweep(order: readonly number[]) {
  const reduced = useLessMotion();
  const motion = useReduceMotion();
  const time = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced) {
      time.set(1);
      return;
    }
    time.set(0);
    time.set(withTiming(1, { duration: 760, easing: Easing.linear, reduceMotion: motion }));
  }, [time, reduced, motion, order]);
  return time;
}

export function Sweep({ time, row }: { time: SharedValue<number>; row: number }) {
  const styles = useStyles();
  const sweep = useAnimatedStyle(() => {
    const t = time.get();
    return { left: `${t * 100}%` as const, opacity: t < 1 ? 0.82 : 0 };
  });
  return <Animated.View pointerEvents="none" testID={`lab-sweep-${row}`} style={[styles.shade, sweep]} />;
}

/** Первоначальные и итоговые цифры остаются доступными независимо от движения. */
export function ScoreCursor({ from, to }: { from: number; to: number }) {
  const styles = useStyles();
  const reduced = useLessMotion();
  const motion = useReduceMotion();
  const step = useSharedValue(reduced ? 1 : 0);
  useEffect(() => {
    if (reduced || from === to) {
      step.set(1);
      return;
    }
    step.set(0);
    step.set(withTiming(1, { duration: 520, easing: Easing.out(Easing.quad), reduceMotion: motion }));
  }, [from, to, reduced, motion, step]);
  const slide = useAnimatedStyle(() => {
    const t = step.get();
    return { left: `${(from + (to - from) * t) * 10}%` as const, opacity: Math.min(1, (1 - t) * 4) };
  });
  if (from === to || reduced) return null;
  return <Animated.View pointerEvents="none" style={[styles.indicator, slide]} />;
}

// Счёт для вопроса вычисляется в новом представлении. Звук только по действию,
// без повторного вызова модели в обработчике и без дублирования при перезагрузке.
export function useAnswerSound(result?: { correct: boolean | undefined }) {
  const asked = useRef(false);
  useEffect(() => {
    if (!result || !asked.current) return;
    asked.current = false;
    playResult(result.correct);
  }, [result]);
  return () => { asked.current = true; };
}

const useStyles = makeStyles(t => ({
  shade: { position: 'absolute', top: 0, bottom: 0, right: 0, backgroundColor: t.colors.card,
    borderLeftWidth: 2, borderLeftColor: t.colors.ink },
  indicator: { position: 'absolute', top: -3, bottom: -3, width: 3, marginLeft: -1.5,
    backgroundColor: t.colors.ink, borderRadius: 1.5 },
}));
