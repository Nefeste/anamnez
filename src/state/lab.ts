// Учебная очередь из трёх проб. Это условные игровые длительности, а не сроки из карты пациента.
// Первые две партии знакомят с параллельной работой. Затем одна проба приезжает позже.
export type Batch = [number, number, number];
type Lot = [Batch, Batch, Batch];
const lots: Lot[] = [
  [[4, 4, 0], [3, 11, 0], [5, 9, 0]],
  [[6, 5, 0], [3, 2, 0], [4, 11, 0]],
  [[4, 12, 6], [6, 9, 0], [2, 6, 0]],
  [[3, 12, 0], [3, 5, 6], [3, 7, 0]],
  [[6, 11, 0], [5, 12, 6], [2, 9, 0]],
  [[2, 3, 6], [3, 10, 0], [3, 12, 0]],
  [[3, 6, 0], [6, 6, 0], [5, 9, 6]],
  [[2, 7, 0], [2, 8, 6], [4, 12, 0]],
  [[4, 8, 0], [5, 4, 0], [4, 10, 4]],
  [[4, 2, 8], [6, 4, 0], [3, 9, 0]],
  [[2, 9, 4], [5, 2, 0], [6, 2, 0]],
  [[6, 11, 0], [4, 9, 0], [5, 4, 6]],
  [[2, 8, 0], [6, 7, 0], [4, 9, 4]],
  [[3, 2, 0], [4, 2, 6], [5, 7, 0]],
  [[6, 12, 4], [4, 10, 0], [5, 4, 0]],
  [[3, 3, 0], [3, 7, 4], [6, 9, 0]],
];

export const lotCount = lots.length;
export const plans = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
export interface Sample {
  name: number;
  work: number;
  lab: number;
  ready: number;
}

export function schedule(samples: readonly Sample[], order: readonly number[]) {
  let free = 0;
  let end = 0;
  const rows = order.map(i => {
    const { work, lab, ready } = samples[i];
    const wait = Math.max(0, ready - free);
    const start = free + wait;
    free = start + work;
    const result = free + lab;
    end = Math.max(end, result);
    return { i, wait, start, free, result };
  });
  return { rows, free, end };
}

export function lastSamples({ rows, end }: ReturnType<typeof schedule>) {
  return rows.filter(r => r.result === end).map(r => r.i);
}

export function addSample(order: readonly number[], index: number) {
  if (!Number.isInteger(index) || index < 0 || index > 2 || order.includes(index)) return order;
  return [...order, index];
}

export function labTask(n: number) {
  const raw = lots[n % lotCount];
  const shift = Math.floor(n / lotCount) % 3;
  const samples = raw.map((_, i) => {
    const [work, lab, ready] = raw[(i + shift) % 3];
    return { name: (n * 3 + i) % 5, work, lab, ready };
  });
  const possible = plans.map(order => ({ order, end: schedule(samples, order).end })).sort((a, b) => a.end - b.end);
  return { samples, target: possible[0].end, best: possible[0].order };
}
