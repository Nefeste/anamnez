// Ход закрытой партии. Проценты уже посчитаны движком по данным на тот момент.
// Сравнивать соседние строки можно только для одной и той же версии.
import type { Decision, VisitView } from '@/state/caseView';
import { db } from '@/content';

/** На экране сводим только реально выведенные строки. По одному симптому
 * могут быть разные результаты, поэтому ключ включает визит и номер ответа. */
export function answerDifferences(view: VisitView) {
  const disputed = view.decision?.disputed;
  if (!disputed?.length) return [];
  return [...view.groups].reverse().flatMap(g => g.card ? [] : g.lines
    .filter(line => disputed.some(d => d.key === g.key && d.f === line.f && d.shown === line.shown))
    .map(line => ({ ...line, key: g.key, name: g.name, at: g.at })));
}

/** На повтор подходят только доступные проверки ещё не отмеченных пунктов. */
export function remainingChecks(view: VisitView, correct = false) {
  const h = correct ? view.correctHypothesis : view.reviewHypothesis;
  if (!view.decision || !h) return [];
  const candidates = [...h.confirm.filter(c => !c.done), ...h.unchecked].flatMap(row => row.exam ? [row.exam] : []);
  return [...new Set(candidates.filter(id => !view.done.includes(id) && !view.unavailable[id]))];
}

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
  const disputed = answerDifferences(view);
  return d.timeline.map((point, i) => {
    const group = ordered[i - 1];
    const row = group?.exam === point.exam ? group : undefined;
    const answers = i === 0 ? view.complaints : row?.lines ?? [];
    // В краткой сводке найденное не должно уходить под десятки «нет».
    // Не показываем несколько производных порогов одного измерения вместо других результатов.
    const details = [...answers].sort((a, b) => Number(b.shown) - Number(a.shown)
      || Number(!!db.findings[a.f]?.value?.of) - Number(!!db.findings[b.f]?.value?.of)
      || (related.get(b.f) ?? 0) - (related.get(a.f) ?? 0));
    const incorrect = row ? disputed.filter(reply => reply.key === row.key) : [];
    const summaryCount = incorrect.length ? Math.min(4, Math.max(2, details.filter(l => l.shown).length))
      : Math.min(2, details.filter(l => !db.findings[l.f]?.value?.of).length || 2);
    const truthBefore = d.timeline[i - 1]?.truthPct;
    const truthBeforeSmall = d.timeline[i - 1]?.truthSmall;
    const beforeSmall = d.timeline[i - 1]?.chosenSmall;
    const before = d.timeline[i - 1]?.chosenPct;
    const after = point.chosenPct;
    const delta = before === undefined || after === undefined ? 0 : after - before;
    return { i, ...point, before, beforeSmall, after, delta, details, summaryCount, incorrect,
      truthBefore, truthBeforeSmall, unclear: row?.unclear };
  });
}

/** Вклад относится ко всему обследованию. Прибор и лаборатория могут измерять
 * один показатель: в списке доводов он один, но оба шага имеют своё время и долю. */
export function changesFor(view: VisitView, steps = visitChanges(view), correct = false) {
  const h = correct ? view.correctHypothesis : view.reviewHypothesis;
  if (!view.decision || !h) return [];
  const relevant = new Set([...h.pro, ...h.con].map(l => l.f));
  return steps.flatMap(step => {
    const before = correct ? step.truthBefore : step.before;
    const after = correct ? step.truthPct : step.after;
    if (before === undefined || after === undefined || !step.exam) return [];
    const line = step.details.find(l => relevant.has(l.f) && db.findings[l.f]?.value && !db.findings[l.f].value?.of);
    if (!line) return [];
    return [{ i: step.i, label: step.label, exam: step.exam, before, after,
      beforeSmall: correct ? step.truthBeforeSmall : step.beforeSmall,
      afterSmall: correct ? step.truthSmall : step.chosenSmall, result: line.text }];
  });
}

// Никакого контрфактического диагноза. Выделяем главный подъём и спад
// из реально пройденной цепочки, а не из альтернативного плана.
export function biggestSwings(points: Decision['timeline'], include: readonly string[] = []) {
  const candidates = points.flatMap((point, index) => {
    const before = points[index - 1]?.chosenPct;
    const after = point.chosenPct;
    if (before === undefined || after === undefined || (before === after && !include.includes(point.exam ?? ''))) return [];
    return [{ index, label: point.label, before, after, beforeSmall: points[index - 1].chosenSmall, afterSmall: point.chosenSmall, delta: after - before }];
  });
  candidates.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  const rise = candidates.find(c => c.delta > 0);
  const drop = candidates.find(c => c.delta < 0);
  return candidates.filter(c => c === drop || c === rise || include.includes(points[c.index].exam ?? '')).sort((a, b) => a.index - b.index);
}
