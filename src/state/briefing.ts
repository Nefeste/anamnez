// Спокойная тренировка между сменами. Локально хранятся только номер серии,
// сделанные выборы и первые результаты, без карточек пациентов и ответов из базы.
import { currentDeck, type CheckChoice, type InterviewDeck, type Path } from './interview';
import type { Pin } from './film';
import { type Envelope, type RawStore, loadSlot, saveSlot } from './saves';

export type Activity = 'interview' | 'film' | 'lab';
export type Score = boolean | null;
export interface Attempt {
  topic?: Path;
  guess?: Path;
  previous?: Path;
  /** Дополнительное сравнение только после основного ответа. */
  check?: CheckChoice;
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
  /** Определяет ту же пару вопросов при возврате к партии или отдельной ошибке. */
  deck: InterviewDeck;
  results: Score[];
  /** Номера шагов с успешной тренировкой после ошибки или подсказки. Зачёт не меняют. */
  corrected: number[];
  /** Повтор ровно одного нерешённого шага из итогов. */
  practice?: number;
  talk: Attempt;
  film: PictureStep;
  lab: QueueStep;
}

export function freshBriefing(n = 0, deck: InterviewDeck = currentDeck): Briefing {
  return { number: n, deck, results: [], corrected: [], talk: {}, film: {}, lab: { order: [], checked: false } };
}

export const activities: Activity[] = ['interview', 'film', 'lab'];
export function sequence(n: number): Activity[] {
  const start = n % activities.length;
  return [...activities.slice(start), ...activities.slice(0, start)];
}

export function beginPractice(b: Briefing, index: number) {
  if (b.practice !== undefined || b.results.length !== activities.length || !Number.isInteger(index)
    || index < 0 || index >= b.results.length || b.results[index] || b.corrected.includes(index)) return b;
  return { ...b, practice: index };
}

export function finishPart(b: Briefing, result: boolean | undefined, mastered = false) {
  if (b.practice !== undefined) {
    const corrected = result || mastered ? [...b.corrected, b.practice] : b.corrected;
    return { ...freshBriefing(b.number, b.deck), results: b.results, corrected };
  }
  if (b.results.length === activities.length) return b;
  const corrected = mastered && result !== true ? [...b.corrected, b.results.length] : b.corrected;
  return { ...freshBriefing(b.number, b.deck), results: [...b.results, result ?? null], corrected };
}

const score = (v: Score) => v === null || typeof v === 'boolean';
const path = (v?: number) => v === undefined || v === 0 || v === 1;
export function validBriefing(b: Briefing): boolean {
  if (!b || !Number.isSafeInteger(b.number) || b.number < 0 || b.number >= 1_000_000) return false;
  if (b.deck !== 'initial' && b.deck !== 'mixed' && b.deck !== currentDeck) return false;
  if (!Array.isArray(b.results) || b.results.length > 3 || !b.results.every(score)) return false;
  if (!Array.isArray(b.corrected) || new Set(b.corrected).size !== b.corrected.length
    || !b.corrected.every(i => Number.isInteger(i) && i >= 0 && i < b.results.length && b.results[i] !== true)) return false;
  if (b.practice !== undefined && (b.results.length !== activities.length || !Number.isInteger(b.practice)
    || b.practice < 0 || b.practice >= b.results.length || b.results[b.practice] || b.corrected.includes(b.practice))) return false;
  if (!b.talk || !b.film || !b.lab || [b.talk, b.film, b.lab].some(x => typeof x !== 'object' || Array.isArray(x))) return false;
  const { topic, guess, previous, check } = b.talk;
  if (![topic, guess, previous].every(path) || (topic === undefined && (guess !== undefined || previous !== undefined))) return false;
  if (check !== undefined && (guess === undefined || (check !== 'tie' && !path(check))
    || sequence(b.number)[b.practice ?? b.results.length] !== 'interview')) return false;
  const { pin, answer, first } = b.film;
  if (pin !== undefined && (!pin || !Number.isFinite(pin.x) || !Number.isFinite(pin.y) || pin.x < 0 || pin.x > 1 || pin.y < 0 || pin.y > 1)) return false;
  if (answer !== undefined && (!['shown', 'miss', 'hit'].includes(answer) || (answer !== 'shown' && !pin) || first === undefined)) return false;
  if (first !== undefined && !score(first)) return false;
  const { order, checked } = b.lab;
  if (typeof checked !== 'boolean' || (b.lab.first !== undefined && typeof b.lab.first !== 'boolean')) return false;
  if (!Array.isArray(order) || new Set(order).size !== order.length || !order.every(i => [0, 1, 2].includes(i))) return false;
  return !checked || (order.length === 3 && b.lab.first !== undefined);
}

const schema = 4;
type Second = Omit<Briefing, 'deck'>;
type Saved = Briefing | Second | Omit<Second, 'corrected'>;

/** В первой схеме были только первые попытки. Успехов за повтор тогда не записывали. */
function restore(e: Envelope<Saved>) {
  if (!e.data || typeof e.data !== 'object') return;
  // Набор и порядок из начатой партии сохраняются до её итогов, в том числе при тренировке.
  if (e.schemaVersion < schema && e.data.talk?.check !== undefined) return;
  const value: Briefing | undefined = e.schemaVersion === 1 ? { ...e.data, corrected: [], deck: 'initial' }
    : e.schemaVersion === 2 && 'corrected' in e.data ? { ...e.data, deck: 'initial' }
    : e.schemaVersion === 3 && 'deck' in e.data && (e.data.deck === 'mixed' || e.data.deck === 'initial') ? e.data
    : e.schemaVersion === schema && 'deck' in e.data ? e.data : undefined;
  return value && validBriefing(value) ? value : undefined;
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
      read ??= loadSlot<Saved>(raw, slot, e => !!restore(e))
        .then(x => publish((x && restore(x.envelope)) ?? freshBriefing(), false))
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
          await saveSlot(raw, slot, value, schema, new Date().toISOString());
          if (state.value === value && state.unsaved) publish(value, false);
        } catch {
          if (state.value === value && !state.unsaved) publish(value, true);
        }
      });
    },
    saved: () => writes,
  };
}
