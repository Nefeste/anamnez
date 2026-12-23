// Игрок выбирает, что выяснить дальше. Читаем только открытые записи и карту.
// Отбираем темы расспроса, без самостоятельного пересчёта вероятностей.
import { db } from '@/content';
import { examInfo, examsByAction, type VisitView } from './caseView';

export type Hint = VisitView['hints'][number];
export interface Lead {
  exam: string;
  finding: string;
  minutes: number;
}

export function openQuestions(v: Pick<VisitView, 'hints' | 'decision' | 'challenges' | 'complaints' | 'results' | 'portrait'
  | 'away' | 'finishing' | 'focus' | 'unavailable' | 'minutes' | 'budget' | 'done'>): Lead[] {
  if (!v.hints.length || v.away || v.finishing || v.decision || v.challenges?.includes('mute')) return [];
  const available = examsByAction(v.portrait).ask.filter(id =>
    examInfo(id).cost === 0 && !v.done.includes(id) && !v.unavailable[id] && (!v.focus || v.focus.includes(id))
    && (v.budget === undefined || examInfo(id).cost <= v.budget.left));
  const checked = new Set([
    ...v.complaints.map(l => l.f), ...v.results.map(l => l.f),
    ...v.done.flatMap(id => db.exams[id]?.checks.map(x => x.f) ?? []),
  ]);
  const primary = v.hints.slice(0, 2);
  const possible = primary.map(h => {
    const topics = new Map<string, number>();
    for (const link of db.conditions[h.id]?.findings ?? []) {
      if (checked.has(link.f) || db.findings[link.f]?.evidence === false || link.when || link.stages) continue;
      topics.set(link.f, Math.max(link.p, topics.get(link.f) ?? 0));
    }
    return topics;
  });
  const options = possible.flatMap((topics, index) => available.flatMap(exam =>
    db.exams[exam].checks.flatMap(({ f, given }) => {
      const weight = topics.get(f);
      if (given || !weight) return [];
      const contrast = weight - (possible[1 - index]?.get(f) ?? 0);
      if (contrast <= 0) return [];
      return [{ exam, finding: f, minutes: v.minutes?.[exam] ?? examInfo(exam).minutes, contrast, index }];
    })));
  options.sort((a, b) => b.contrast - a.contrast || a.minutes - b.minutes);
  const first = options[0];
  if (!first) return [];
  const second = options.find(x => x.exam !== first.exam && x.index !== first.index)
    ?? options.find(x => x.exam !== first.exam);
  return (second ? [first, second] : [first]).map(({ exam, finding, minutes }) => ({ exam, finding, minutes }));
}

export function shiftOf(before: Hint, after: Hint[]) {
  const now = after.find(h => h.id === before.id);
  if (!now) return undefined;
  if (before.word !== undefined || now.word !== undefined) {
    return before.word && now.word ? [before.word, now.word] as const : undefined;
  }
  return [before.outOf10, now.outOf10] as const;
}
