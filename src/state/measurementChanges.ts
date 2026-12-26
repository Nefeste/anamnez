// Изменения только по уже полученным проверкам. Никаких сведений об
// истинном диагнозе, невыполненных исследованиях или будущих результатах.
import { db } from '@/content';
import type { Belief } from '@/engine/med/infer';
import { displayedConfidence, hintCandidates, type ModelEstimate, type ResultGroup } from './caseView';

interface ReadingMove {
  label: string;
  at: string;
  before: ModelEstimate;
  after: ModelEstimate;
}
export interface MeasurementChange {
  id: string;
  name: string;
  current: ReadingMove;
  earlier?: ReadingMove;
}

/** Снимки уверенности идут от входа к последнему шагу, группы в карте
 * лежат в обратном порядке. Сравниваем одну и ту же версию на соседних
 * шагах, даже если она только что вышла из пятёрки или вернулась. */
export function withMeasurementChanges(groups: ResultGroup[], history: readonly Belief[][]): ResultGroup[] {
  if (history.length !== groups.length + 1) return groups;
  const rising = new Map<string, ReadingMove>();
  const falling = new Map<string, ReadingMove>();
  const result = groups.slice();
  for (let i = 0; i < groups.length; i++) {
    const index = groups.length - 1 - i;
    const g = groups[index];
    if (g.card || g.image || db.exams[g.exam]?.kind === 'ask' || !g.lines.some(l => {
      const value = db.findings[l.f]?.value;
      return value && !value.of;
    })) continue;
    const before = history[i], after = history[i + 1];
    const ids = new Set([...hintCandidates(before), ...hintCandidates(after)].map(b => b.id));
    const changes: MeasurementChange[] = [];
    for (const id of ids) {
      const left = before.find(b => b.id === id), right = after.find(b => b.id === id);
      if (!left || !right) continue;
      const current: ReadingMove = {
        label: g.name, at: g.at, before: displayedConfidence(left.p), after: displayedConfidence(right.p),
      };
      const delta = current.after.confidence - current.before.confidence;
      if (!delta) continue;
      const earlier = (delta > 0 ? falling : rising).get(id);
      changes.push({ id, name: db.conditions[id].name.ru, current, ...(earlier ? { earlier } : {}) });
      (delta > 0 ? rising : falling).set(id, current);
    }
    const impact = (entry: MeasurementChange) => Math.abs(entry.current.after.confidence - entry.current.before.confidence);
    changes.sort((a, b) => impact(b) - impact(a));
    const visible = hintCandidates(after);
    const lead = visible[0];
    if (!lead || !changes.length) {
      result[index] = { ...g, changes };
      continue;
    }
    const estimate = displayedConfidence(lead.p);
    const tied = visible.filter(v => displayedConfidence(v.p).confidence === estimate.confidence).length;
    result[index] = {
      ...g, changes,
      leaderAtResult: { id: lead.id, name: db.conditions[lead.id].name.ru, estimate, tied },
    };
  }
  return result;
}
