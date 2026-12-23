// Спокойная тренировка между сменами. Локально хранятся только номер серии,
// сделанные выборы и первые результаты, без карточек пациентов и ответов из базы.
import type { Path } from './interview';
import type { Pin } from './film';
import { type RawStore, loadSlot, saveSlot } from './saves';

export type Activity = 'interview' | 'film' | 'lab';
export type Score = boolean | null;
export interface Attempt {
  topic?: Path;
  guess?: Path;
  previous?: Path;
}
export interface PictureStep {
  pin?: Pin;
  answer?: 'shown' | 'hit' | 'miss';
  first?: Score;
}
export interface QueueStep {
  order: readonly number[];
  checked: boolean;
  first?: boolean;
}
export interface Briefing {
  number: number;
  results: Score[];
  talk: Attempt;
  film: PictureStep;
  lab: QueueStep;
}

export function freshBriefing(n = 0): Briefing {
  return { number: n, results: [], talk: {}, film: {}, lab: { order: [], checked: false } };
}

export const activities: Activity[] = ['interview', 'film', 'lab'];
export function sequence(n: number): Activity[] {
  const start = n % activities.length;
  return [...activities.slice(start), ...activities.slice(0, start)];
}

export function finishPart(b: Briefing, result: boolean | undefined) {
  if (b.results.length === activities.length) return b;
  return { ...freshBriefing(b.number), results: [...b.results, result ?? null] };
}

const score = (v: Score) => v === null || typeof v === 'boolean';
const path = (v?: number) => v === undefined || v === 0 || v === 1;
export function validBriefing(b: Briefing): boolean {
  if (!b || !Number.isSafeInteger(b.number) || b.number < 0 || b.number >= 1_000_000) return false;
  if (!Array.isArray(b.results) || b.results.length > 3 || !b.results.every(score)) return false;
  if (!b.talk || !b.film || !b.lab || [b.talk, b.film, b.lab].some(x => typeof x !== 'object' || Array.isArray(x))) return false;
  const { topic, guess, previous } = b.talk;
  if (![topic, guess, previous].every(path) || (topic === undefined && (guess !== undefined || previous !== undefined))) return false;
  const { pin, answer, first } = b.film;
  if (pin !== undefined && (!pin || !Number.isFinite(pin.x) || !Number.isFinite(pin.y) || pin.x < 0 || pin.x > 1 || pin.y < 0 || pin.y > 1)) return false;
  if (answer !== undefined && (!['shown', 'miss', 'hit'].includes(answer) || (answer !== 'shown' && !pin) || first === undefined)) return false;
  if (first !== undefined && !score(first)) return false;
  const { order, checked } = b.lab;
  if (typeof checked !== 'boolean' || (b.lab.first !== undefined && typeof b.lab.first !== 'boolean')) return false;
  if (!Array.isArray(order) || new Set(order).size !== order.length || !order.every(i => [0, 1, 2].includes(i))) return false;
  return !checked || (order.length === 3 && b.lab.first !== undefined);
}

export function briefingStore(raw: RawStore) {
  const listeners = new Set<() => void>();
  let state: { value?: Briefing; unsaved: boolean } = { unsaved: false };
  const publish = (value: Briefing, unsaved: boolean) => {
    state = { value, unsaved };
    for (const f of listeners) f();
  };
  let read: Promise<void> | undefined;
  let writes = Promise.resolve();
  const slot = 'briefing';
  return {
    subscribe(f: () => void) {
      listeners.add(f);
      return () => { listeners.delete(f); };
    },
    snapshot: () => state,
    open() {
      read ??= loadSlot<Briefing>(raw, slot, e => e.schemaVersion === 1 && validBriefing(e.data))
        .then(x => publish(x?.envelope.data ?? freshBriefing(), false))
        .catch(() => publish(freshBriefing(), true));
      return read;
    },
    change(from: Briefing, value: Briefing) {
      if (state.value !== from || value === from || !validBriefing(value)) return;
      publish(value, state.unsaved);
      // Если нажатий несколько, пишем последнюю целую карточку, а не её промежуточные состояния.
      writes = writes.then(async () => {
        if (state.value !== value) return;
        try {
          await saveSlot(raw, slot, value, 1, new Date().toISOString());
          if (state.value === value && state.unsaved) publish(value, false);
        } catch {
          if (state.value === value && !state.unsaved) publish(value, true);
        }
      });
    },
    saved: () => writes,
  };
}
