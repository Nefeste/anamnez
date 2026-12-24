import { useEffect, useSyncExternalStore } from 'react';
import { T } from '@/i18n';
import { briefingStore, sequence } from './briefing';
import { rawStore } from './storage';

const training = briefingStore(rawStore);

function caption() {
  const b = training.snapshot().value;
  const t = T.briefing;
  if (!b || !(b.number || b.results.length || b.talk.topic !== undefined)) return t.menuHint;
  const i = b.results.length;
  if (b.practice !== undefined) return t.practice(t.stages[sequence(b.number)[b.practice]]);
  return i === 3 ? t.summary(b.number + 1) : t.resume(i + 1, t.stages[sequence(b.number)[i]]);
}

/** Подписываем меню только на текст строки. Перемещения метки меню не перерисовывают. */
export function useBriefingHint() {
  const title = useSyncExternalStore(training.subscribe, caption, caption);
  useEffect(() => { void training.open(); }, []);
  return title;
}

export function useBriefing() {
  const state = useSyncExternalStore(training.subscribe, training.snapshot, training.snapshot);
  useEffect(() => { void training.open(); }, []);
  return { ...state, change: training.change };
}
