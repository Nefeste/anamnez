// У одиночного приёма процедуры идут в порядке выбора. После каждой запускается
// подготовка результата (см. visit.ts). Для смены с очередью эти сроки неприменимы.
import { db } from '@/content';
import type { Id } from '@/content/types';
import { hhmm } from './caseView';

export function orderEstimate(start: number, selected: readonly Id[]) {
  let procedure = 0;
  const items = selected.map(exam => {
    const e = db.exams[exam];
    procedure += e.time.procedure;
    const offset = procedure + (e.time.turnaround ?? 0) + (e.time.report ?? 0);
    return {
      exam, name: e.name.ru, ready: hhmm(start + offset), offset,
      nextDay: Math.floor((start + offset) / 1440) > Math.floor(start / 1440),
    };
  });
  const earliest = items.length ? Math.min(...items.map(i => i.offset)) : 0;
  const elapsed = Math.max(procedure, ...items.map(i => i.offset));
  const next = (n: number) => Math.floor((start + n) / 1440) > Math.floor(start / 1440);
  return {
    items, earliest, elapsed, procedure, start: hhmm(start), free: hhmm(start + procedure),
    first: hhmm(start + earliest), last: hhmm(start + elapsed),
    nextDay: next(elapsed), freeTomorrow: next(procedure), firstTomorrow: next(earliest),
  };
}

export function firstInLine(items: readonly Id[], exam: Id) {
  return items.includes(exam) ? [exam, ...items.filter(x => x !== exam)] : [...items];
}
