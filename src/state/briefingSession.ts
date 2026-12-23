import { useEffect, useSyncExternalStore } from 'react';
import { briefingStore } from './briefing';
import { rawStore } from './storage';

const training = briefingStore(rawStore);

export function useBriefing() {
  const state = useSyncExternalStore(training.subscribe, training.snapshot, training.snapshot);
  useEffect(() => { void training.open(); }, []);
  return { ...state, change: training.change };
}
