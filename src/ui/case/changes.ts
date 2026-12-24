// Ход закрытой партии. Проценты уже посчитаны движком по данным на тот момент.
// Сравнивать соседние строки можно только для одной и той же версии.
import type { Decision, VisitView } from '@/state/caseView';
import { db } from '@/content';

export function visitChanges(view: VisitView) {
  const d = view.decision;
  if (!d?.diagnosis) return [];
  const related = new Map<string, number>();
  for (const link of db.conditions[d.diagnosis]?.findings ?? []) {
    related.set(link.f, Math.max(related.get(link.f) ?? 0, link.p));
  }
  // В карте последнее обследование идёт первым. Номер особенно важен при
  // повторном заборе. Если последовательность не совпала, не приписываем результат.
  const ordered = [...view.groups].reverse();
  return d.timeline.map((point, i) => {
    const group = ordered[i - 1];
    const row = group?.exam === point.exam ? group : undefined;
    const answers = i === 0 ? view.complaints : row?.lines ?? [];
    // В краткой сводке найденное не должно уходить под десятки «нет».
    // Не показываем несколько производных порогов одного измерения вместо других результатов.
    const details = [...answers].sort((a, b) => Number(b.shown) - Number(a.shown)
      || Number(!!db.findings[a.f]?.value?.of) - Number(!!db.findings[b.f]?.value?.of)
      || (related.get(b.f) ?? 0) - (related.get(a.f) ?? 0));
    const summaryCount = Math.min(2, details.filter(l => !db.findings[l.f]?.value?.of).length || 2);
    const before = d.timeline[i - 1]?.chosenPct;
    const after = point.chosenPct;
    const delta = before === undefined || after === undefined ? 0 : after - before;
    return { i, ...point, before, after, delta, details, summaryCount, unclear: row?.unclear };
  });
}

// Никакого контрфактического диагноза. Выделяем главный подъём и спад
// из реально пройденной цепочки, а не из альтернативного плана.
export function biggestSwings(points: Decision['timeline']) {
  const candidates = points.flatMap((point, index) => {
    const before = points[index - 1]?.chosenPct;
    const after = point.chosenPct;
    if (before === undefined || after === undefined || before === after) return [];
    return [{ index, label: point.label, before, after, delta: after - before }];
  });
  candidates.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const rise = candidates.find(c => c.delta > 0);
  const drop = candidates.find(c => c.delta < 0);
  return candidates.filter(c => c === drop || c === rise).sort((a, b) => a.index - b.index);
}
