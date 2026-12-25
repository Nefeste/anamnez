// Игрок выбирает, что выяснить дальше. Читаем только открытые записи и карту.
// Отбираем темы расспроса, без самостоятельного пересчёта вероятностей.
import { db } from '@/content';
import { evidenceFor } from '@/engine/med/differential';
import { contextOf } from '@/engine/med/infer';
import { examInfo, examsByAction, type Line, type ResultGroup, type VisitView } from './caseView';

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
  if (before.estimate && now.estimate) return [before.estimate.confidence, now.estimate.confidence] as const;
  return [before.outOf10, now.outOf10] as const;
}

/**
 * Показываем доводы с доски гипотез. Это не разложение вероятности на слагаемые:
 * после вопроса заново оценивается весь ряд. Не считаем единственную фразу причиной сдвига.
 * В рассказ попадает лишь то, что можно найти в этой же реплике пациента.
 */
export function replyEvidence(v: VisitView, before: Hint[], reply: ResultGroup) {
  if (!v.hints.length || !v.interviewContext || v.decision || reply.card || !reply.fresh) return [];
  const heard = [...v.complaints, ...v.results];
  const ctx = contextOf(db, { ...v.portrait, ...v.interviewContext }, heard);
  const visible = (f: string, shown: boolean) => reply.lines.find(l => l.f === f && l.shown === shown);
  const known = new Set(heard.filter(l => l.exam !== reply.exam).map(l => l.f));
  const added = v.hints.filter(h => !before.some(b => b.id === h.id));
  return [...before, ...added].map(h => {
    const ev = evidenceFor(db, h.id, heard, ctx, v.portrait, v.done);
    const pro = ev.pro.flatMap(p => known.has(p.f) ? [] : visible(p.f, true) ?? []).at(0);
    const against = ev.con.flatMap(p => p.kind === 'absent' && !known.has(p.f) ? visible(p.f, false) ?? [] : []).slice(0, 2);
    const change = shiftOf(h, v.hints);
    const up = added.includes(h) || !!(change && typeof change[0] === 'number' && typeof change[1] === 'number' && change[1] > change[0]);
    const down = !change || (typeof change[0] === 'number' && typeof change[1] === 'number' && change[1] < change[0]);
    return { h, pro, against, up, down, added: added.includes(h) };
  });
}

/** Первые строки и окно с полным ответом повторяют важные для сравнения слова. */
export function highlighted(rows: ReturnType<typeof replyEvidence>): Line[] {
  const first = rows.flatMap(r => r.up && r.pro ? [r.pro] : []);
  const absent = rows.filter(r => r.down).flatMap(r => r.against);
  return [...new Set([...first, ...absent, ...rows.flatMap(r => r.against)])].slice(0, 3);
}
