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

export function schedule(samples: readonly Sample[], order: readonly number[], single = false) {
  let free = 0;
  let end = 0;
  const rows = order.map(i => {
    const { work, lab, ready } = samples[i];
    const wait = Math.max(0, ready - free);
    const start = free + wait;
    free = start + work;
    // Подготовка следующей пробы не останавливается, пока прибор занят.
    const queued = single ? Math.max(0, end - free) : 0;
    const result = free + queued + lab;
    end = Math.max(end, result);
    return { i, wait, start, free, result, ...(queued ? { queued } : {}) };
  });
  return { rows, free, end };
}

export function lastSamples({ rows, end }: ReturnType<typeof schedule>) {
  return rows.filter(r => r.result === end).map(r => r.i);
}

export function addSample(order: readonly number[], index: number, size = 3) {
  if (!Number.isInteger(index) || index < 0 || index >= size || order.includes(index)) return order;
  return [...order, index];
}

/** Позиция относится к отправке, а не к неподвижной карточке на экране. */
export function moveEarlier(order: readonly number[], slot: number) {
  if (!Number.isInteger(slot) || slot <= 0 || slot >= order.length) return order;
  const updated = [...order];
  [updated[slot-1], updated[slot]] = [updated[slot], updated[slot-1]];
  return updated;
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

/** До 1.1.18 порядок заданий определялся одним номером летучки.
 * Запись старой партии, включая тренировку, должна восстановить именно ту задачу. */
export type Programme = 'classic' | 'course';
type Puzzle = {
  lot: Lot | [Batch, Batch, Batch, Batch];
  single?: true;
  /** Индекс пробы в исходной раскладке и её собственный предельный срок. */
  urgent?: [number, number];
};

// Подготовка, анализ, доставка в условных минутах. Новое условие в первых
// шести партиях появляется отдельно, затем решаются сочетания условий.
const course: Puzzle[] = [
  { lot: lots[0] },
  { lot: lots[1] },
  { lot: lots[2] },
  { lot: [[5, 10, 0], [7, 12, 0], [4, 4, 0]], urgent: [2, 9] },
  { lot: lots[12] },
  { lot: [[2, 4, 0], [6, 3, 0], [3, 9, 0]], single: true },
  { lot: [[7, 2, 10], [7, 6, 0], [8, 9, 0]], urgent: [0, 19] },
  { lot: [[7, 12, 11], [3, 10, 0], [5, 11, 0]], single: true },
  { lot: [[3, 9, 0], [7, 4, 0], [3, 10, 7], [7, 2, 0]] },
  { lot: [[8, 3, 0], [5, 11, 10], [7, 10, 0], [6, 5, 0]], urgent: [1, 26] },
  { lot: [[2, 6, 0], [5, 9, 0], [8, 5, 0], [4, 3, 6]], single: true, urgent: [2, 16] },
  { lot: [[6, 2, 0], [4, 11, 4], [6, 13, 7], [2, 12, 0]] },
  { lot: [[7, 3, 0], [5, 8, 0], [3, 6, 0], [7, 7, 0]], single: true, urgent: [0, 13] },
  { lot: lots[6] },
  { lot: [[5, 7, 6], [6, 5, 9], [4, 2, 0], [7, 10, 0]], urgent: [1, 20] },
  { lot: [[7, 2, 0], [3, 9, 0], [6, 13, 0], [2, 3, 6]], single: true, urgent: [3, 13] },
  { lot: [[4, 11, 7], [6, 3, 0], [8, 7, 0], [4, 9, 0]] },
  { lot: [[5, 6, 0], [7, 13, 8], [2, 5, 0], [7, 12, 5]], single: true },
  { lot: [[5, 13, 0], [2, 4, 4], [3, 11, 0]], urgent: [1, 12] },
  { lot: [[7, 13, 0], [8, 10, 0], [6, 7, 8], [7, 9, 0]], urgent: [2, 23] },
  { lot: [[5, 11, 0], [8, 8, 7], [5, 4, 8], [2, 10, 0]], single: true, urgent: [2, 20] },
  { lot: [[4, 11, 0], [2, 3, 0], [7, 7, 11], [8, 5, 0]], single: true },
  { lot: [[8, 7, 0], [4, 9, 0], [8, 11, 7], [8, 13, 9]] },
  { lot: [[8, 2, 0], [2, 12, 0], [4, 6, 0], [3, 8, 0]], single: true, urgent: [0, 13] },
  { lot: [[3, 12, 0], [2, 5, 0], [4, 4, 0], [4, 6, 8]], single: true, urgent: [3, 19] },
  { lot: [[2, 9, 5], [8, 11, 0], [4, 5, 0], [7, 6, 9]], urgent: [0, 16] },
  { lot: [[5, 5, 0], [6, 7, 8], [5, 8, 7], [6, 2, 0]], single: true },
];
export const courseLength = course.length;
const intro = 8;
const period = courseLength - intro;
const extended = plans.flatMap(plan => Array.from({ length: 4 }, (_, n) => [...plan.slice(0, n), 3, ...plan.slice(n)]));
export const permutations = (count: number) => count === 4 ? extended : plans;

export function labSize(n: number, programme: Programme) {
  return programme === 'classic' ? 3 : course[n < intro ? n : intro + (n - intro) % period].lot.length;
}

export interface LabRound {
  samples: Sample[];
  single: boolean;
  priority?: { index: number; deadline: number };
  target: number;
  best: number[];
}

/** Общее время считается только среди порядков, не срывающих личный срок. */
export function labRound(n: number, programme: Programme = 'course'): LabRound {
  if (programme === 'classic') return { ...labTask(n), single: false };
  const puzzle = course[n < intro ? n : intro + (n - intro) % period];
  const { lot, urgent, single = false } = puzzle;
  const turn = n < intro ? 0 : Math.floor((n - intro) / period) % lot.length;
  const samples = lot.map((_, i) => {
    const [work, lab, ready] = lot[(i + turn) % lot.length];
    return { name: (n * 3 + i) % 5, work, lab, ready };
  });
  const priority = urgent ? { index: (urgent[0] + lot.length - turn) % lot.length, deadline: urgent[1] } : undefined;
  let target = Infinity;
  let best: number[] = [];
  for (const order of permutations(samples.length)) {
    const plan = schedule(samples, order, single);
    if (priority && plan.rows.some(r => r.i === priority.index && r.result > priority.deadline)) continue;
    if (plan.end < target) { best = order; target = plan.end; }
  }
  return { samples, single, priority, target, best };
}

export const independentPlan = (n: number, programme: Programme) => programme === 'course' && n >= 3;

export function projection(task: LabRound, order: readonly number[]) {
  const plan = schedule(task.samples, order, task.single);
  const { priority } = task;
  const urgent = priority && plan.rows.find(r => r.i === priority.index);
  const miss = priority && urgent ? Math.max(0, urgent.result - priority.deadline) : 0;
  return { ...plan, miss, success: !miss && plan.end <= task.target };
}
