// Спокойная тренировка между сменами. Локально хранятся только номер серии,
// сделанные выборы и первые результаты, без карточек пациентов и ответов из базы.
import { currentDeck, otherPath, type CheckChoice, type InterviewDeck, type Path } from './interview';
import type { Pin } from './film';
import { labSize, moveEarlier, type Programme } from './lab';
import { type Envelope, type RawStore, loadSlot, saveSlot } from './saves';

export type Activity = 'interview' | 'film' | 'lab';
export type Score = boolean | null;
export interface Attempt {
  topic?: Path;
  guess?: Path;
  previous?: Path;
  /** Дополнительное сравнение только после основного ответа. */
  check?: CheckChoice;
  /** До раскрытия очков — прогноз лидера или разрыва. Второе нажатие отменяет его. */
  forecast?: CheckChoice;
  /** Ответ сделан по формулировке до раскрытия чисел. */
  predicted?: true;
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
  /** Для отмены обмена соседей достаточно повторить его на тех же позициях. */
  swaps?: readonly number[];
}
export interface Briefing {
  number: number;
  /** Определяет ту же пару вопросов при возврате к партии или отдельной ошибке. */
  deck: InterviewDeck;
  /** Условие очереди и порядок снимков закреплены до перехода к следующей партии. */
  programme: Programme;
  results: Score[];
  /** Номера шагов с успешной тренировкой после ошибки или подсказки. Зачёт не меняют. */
  corrected: number[];
  /** Открыл расчёт до сдачи очереди. На очки это не влияет. */
  planShown?: true;
  /** Путь и основной ответ, а не реплика последующего сравнения. */
  opening?: { topic: Path; guess: Path };
  /** До девяти предыдущих зачётов. Десятый — текущий, повторно его не суммируем. */
  recent?: readonly number[];
  /** Повтор ровно одного нерешённого шага из итогов. */
  practice?: number;
  talk: Attempt;
  film: PictureStep;
  lab: QueueStep;
}

export function freshBriefing(n = 0, deck: InterviewDeck = currentDeck, programme: Programme = 'course'): Briefing {
  return { number: n, deck, programme, results: [], corrected: [], talk: {}, film: {}, lab: { order: [], checked: false } };
}

export const activities: Activity[] = ['interview', 'film', 'lab'];
export function sequence(n: number): Activity[] {
  const start = n % activities.length;
  return [...activities.slice(start), ...activities.slice(0, start)];
}

export function advanceBriefing(b: Briefing): Briefing {
  if (b.practice !== undefined || b.results.length !== activities.length) return b;
  const next = freshBriefing((b.number + 1) % 1_000_000);
  return { ...next, recent: [...(b.recent ?? []), b.results.filter(Boolean).length].slice(-9) };
}

export function recentScore(b: Briefing) {
  if (!b.recent?.length || b.results.length !== activities.length) return;
  const count = b.recent.length + 1;
  return { count, earned: b.recent.reduce((sum, v) => sum + v, b.results.filter(Boolean).length), max: count * activities.length };
}

export function promoteSample(step: QueueStep, slot: number, size: number): QueueStep {
  if (step.checked || step.order.length !== size) return step;
  const order = moveEarlier(step.order, slot);
  if (order === step.order) return step;
  return { ...step, order, swaps: [...(step.swaps ?? []), slot] };
}

export function undoSample(step: QueueStep): QueueStep {
  if (step.checked || !step.order.length) return step;
  const { swaps, ...rest } = step;
  if (!swaps?.length) return { ...rest, order: step.order.slice(0,-1) };
  const order = moveEarlier(step.order, swaps[swaps.length - 1]);
  return swaps.length > 1 ? { ...rest, order, swaps: swaps.slice(0,-1) } : { ...rest, order };
}

export function beginPractice(b: Briefing, index: number) {
  if (b.practice !== undefined || b.results.length !== activities.length || !Number.isInteger(index)
    || index < 0 || index >= b.results.length || b.results[index] || b.corrected.includes(index)) return b;
  return { ...b, practice: index };
}

export function finishPart(b: Briefing, result: boolean | undefined, mastered = false) {
  const round = freshBriefing(b.number, b.deck, b.programme);
  if (b.planShown) round.planShown = true;
  if (b.opening) round.opening = b.opening;
  if (b.recent) round.recent = b.recent;
  if (b.practice !== undefined) {
    const corrected = result || mastered ? [...b.corrected, b.practice] : b.corrected;
    return { ...round, results: b.results, corrected };
  }
  if (b.results.length === activities.length) return b;
  if (b.programme === 'course' && sequence(b.number)[b.results.length] === 'interview') {
    const { topic, guess, previous } = b.talk;
    if (topic !== undefined && guess !== undefined) {
      round.opening = { topic: previous === undefined ? topic : otherPath(topic), guess: previous ?? guess };
    }
  }
  const corrected = mastered && result !== true ? [...b.corrected, b.results.length] : b.corrected;
  return { ...round, results: [...b.results, result ?? null], corrected };
}

const score = (v: Score) => v === null || typeof v === 'boolean';
const path = (v?: number) => v === undefined || v === 0 || v === 1;
export function validBriefing(b: Briefing): boolean {
  if (!b || !Number.isSafeInteger(b.number) || b.number < 0 || b.number >= 1_000_000) return false;
  if (b.programme !== 'classic' && b.programme !== 'course') return false;
  if (b.planShown !== undefined && (b.planShown !== true || b.programme !== 'course' || b.number < 3)) return false;
  if (b.deck !== 'initial' && b.deck !== 'mixed' && b.deck !== currentDeck) return false;
  if (!Array.isArray(b.results) || b.results.length > 3 || !b.results.every(score)) return false;
  if (b.recent !== undefined && (!Array.isArray(b.recent) || b.recent.length > 9
    || !b.recent.every(n => Number.isInteger(n) && n >= 0 && n <= activities.length))) return false;
  if (b.opening !== undefined && (b.programme !== 'course' || !b.opening
    || ![b.opening.topic, b.opening.guess].every(v => v === 0 || v === 1)
    || sequence(b.number).indexOf('interview') >= b.results.length)) return false;
  if (!Array.isArray(b.corrected) || new Set(b.corrected).size !== b.corrected.length
    || !b.corrected.every(i => Number.isInteger(i) && i >= 0 && i < b.results.length && b.results[i] !== true)) return false;
  if (b.practice !== undefined && (b.results.length !== activities.length || !Number.isInteger(b.practice)
    || b.practice < 0 || b.practice >= b.results.length || b.results[b.practice] || b.corrected.includes(b.practice))) return false;
  if (!b.talk || !b.film || !b.lab || [b.talk, b.film, b.lab].some(x => typeof x !== 'object' || Array.isArray(x))) return false;
  const { topic, guess, previous, check, forecast } = b.talk;
  if (![topic, guess, previous].every(path) || (topic === undefined && (guess !== undefined || previous !== undefined))) return false;
  if (check !== undefined && (guess === undefined || (check !== 'tie' && !path(check))
    || sequence(b.number)[b.practice ?? b.results.length] !== 'interview')) return false;
  if (b.talk.predicted !== undefined && (b.talk.predicted !== true || check === undefined || b.programme !== 'course')) return false;
  if (forecast !== undefined && (b.programme !== 'course' || topic === undefined || guess !== undefined
    || (previous === undefined && b.number === 0)
    || (forecast !== 'tie' && !path(forecast)) || sequence(b.number)[b.practice ?? b.results.length] !== 'interview')) return false;
  const { pin, answer, first } = b.film;
  if (pin !== undefined && (!pin || !Number.isFinite(pin.x) || !Number.isFinite(pin.y) || pin.x < 0 || pin.x > 1 || pin.y < 0 || pin.y > 1)) return false;
  if (answer !== undefined && (!['shown', 'miss', 'hit'].includes(answer) || (answer !== 'shown' && !pin) || first === undefined)) return false;
  if (first !== undefined && !score(first)) return false;
  const { order, checked } = b.lab;
  if (typeof checked !== 'boolean' || (b.lab.first !== undefined && typeof b.lab.first !== 'boolean')) return false;
  const size = labSize(b.number, b.programme);
  if (!Array.isArray(order) || new Set(order).size !== order.length || !order.every(i => Number.isInteger(i) && i >= 0 && i < size)) return false;
  if (b.lab.swaps !== undefined && (!Array.isArray(b.lab.swaps) || order.length !== size
    || !b.lab.swaps.every(n => Number.isInteger(n) && n > 0 && n < size))) return false;
  return !checked || (order.length === size && b.lab.first !== undefined);
}

const schema = 5;
type Fourth = Omit<Briefing, 'programme'>;
type Second = Omit<Fourth, 'deck'>;
type Saved = Briefing | Fourth | Second | Omit<Second, 'corrected'>;

/** В первой схеме были только первые попытки. Успехов за повтор тогда не записывали. */
function restore(e: Envelope<Saved>) {
  if (!e.data || typeof e.data !== 'object') return;
  // Набор и порядок из начатой партии сохраняются до её итогов, в том числе при тренировке.
  if (e.schemaVersion < 4 && e.data.talk?.check !== undefined) return;
  if (e.schemaVersion < schema && 'programme' in e.data) return;
  const value: Briefing | undefined = e.schemaVersion === 1 ? { ...e.data, corrected: [], deck: 'initial', programme: 'classic' }
    : e.schemaVersion === 2 && 'corrected' in e.data ? { ...e.data, deck: 'initial', programme: 'classic' }
    : e.schemaVersion === 3 && 'deck' in e.data && (e.data.deck === 'mixed' || e.data.deck === 'initial') ? { ...e.data, programme: 'classic' }
    : e.schemaVersion === 4 && 'deck' in e.data ? { ...e.data, programme: 'classic' }
    : e.schemaVersion === schema && 'deck' in e.data && 'programme' in e.data ? e.data : undefined;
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
