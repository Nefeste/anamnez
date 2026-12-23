import type { Decision } from '@/state/caseView';

/** В уже закрытом приёме сравниваем соседние шаги на той же округлённой шкале, что видит игрок. */
export function turningPoint(steps: Decision['timeline'], chosenOnly = false) {
  let best: { index: number; label: string; before: number; after: number; column: 'truth' | 'chosen' } | undefined;
  let magnitude = 0;
  for (let i = 1; i < steps.length; i++) {
    for (const column of ['chosen', 'truth'] as const) {
      if (chosenOnly && column === 'truth') continue;
      const before = steps[i - 1][column];
      const after = steps[i][column];
      const delta = Math.abs(after - before);
      if (delta <= magnitude) continue;
      magnitude = delta;
      best = { index: i, label: steps[i].label, before, after, column };
    }
  }
  return best;
}
