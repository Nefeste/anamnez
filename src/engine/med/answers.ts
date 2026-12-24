// В расспросе четыре независимых ответа об одном симптоме. Если назван
// большой срок, а меньший отрицается, ни один из этих двух ответов нельзя
// использовать как надёжный довод. Другие признаки и сам журнал сохраняем.
import type { Observation } from './types';

const cough = ['sym.cough', 'sym.cough_long', 'sym.cough_3w', 'sym.chronic_cough'] as const;
const rank = new Map<string, number>(cough.map((f, i) => [f, i]));

export function uncertainAnswers(answers: readonly Pick<Observation, 'f' | 'shown'>[]): ReadonlySet<string> | undefined {
  let earliestNo = cough.length as number;
  let latestYes = -1;
  for (const a of answers) {
    const i = rank.get(a.f);
    if (i === undefined) continue;
    if (a.shown) latestYes = Math.max(latestYes, i);
    else earliestNo = Math.min(earliestNo, i);
  }
  if (earliestNo >= latestYes) return;
  // Любой ответ между ними противоречит хотя бы одной из границ.
  return new Set(cough.slice(earliestNo, latestYes + 1));
}
