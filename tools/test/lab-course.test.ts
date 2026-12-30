import { expect, test } from 'bun:test';
import { addSample, courseLength, labRound, labSize, labTask, permutations, projection, type LabRound } from '../../src/state/lab';

// Независимый пошаговый расчёт, включая момент передачи от подготовки к прибору.
function clock(task: LabRound, order: number[]) {
  const finishes: number[] = [];
  let hands = 0, instrument = 0;
  const rows = order.map(i => {
    const s = task.samples[i];
    const was = hands;
    while (hands < s.ready) hands++;
    const start = hands;
    for (let j = 0; j < s.work; j++) hands++;
    const begin = task.single ? Math.max(hands, instrument) : hands;
    instrument = begin;
    for (let j = 0; j < s.lab; j++) instrument++;
    finishes[i] = instrument;
    return [start - was, start, hands, begin - hands, instrument];
  });
  const end = Math.max(0, ...finishes.filter(Number.isFinite));
  const p = task.priority;
  const miss = p ? Math.max(0, (finishes[p.index] ?? 0) - p.deadline) : 0;
  return { end, miss, rows };
}

function longestReady(task: LabRound) {
  const order: number[] = [];
  let free = 0;
  while (order.length < task.samples.length) {
    const choices = task.samples.map((s, i) => ({ ...s, i })).filter(v => !order.includes(v.i));
    free = Math.max(free, Math.min(...choices.map(v => v.ready)));
    const pick = choices.filter(v => v.ready <= free).sort((a,b) => b.lab - a.lab)[0];
    free += pick.work;
    order.push(pick.i);
  }
  return projection(task, order).success;
}

test('все порядки 3 и 4 проб, одинаковые сроки, смена раскладки, нет единственной универсальной тактики', () => {
  const wins: number[] = [];
  for (let n = 0; n < 4 * courseLength; n++) {
    const task = labRound(n);
    expect(task.samples.length).toBe(labSize(n, 'course'));
    expect(labSize(n, 'classic')).toBe(3);
    expect(labRound(n, 'classic')).toEqual({ ...labTask(n), single: false });
    expect(new Set(task.samples.map(s => s.name)).size).toBe(task.samples.length);
    const variants = permutations(task.samples.length);
    expect(new Set(variants.map(a => a.join())).size).toBe(task.samples.length === 4 ? 24 : 6);
    const valid = variants.filter(order => {
      expect(new Set(order).size).toBe(task.samples.length);
      const expected = clock(task, order);
      const plan = projection(task, order);
      expect(plan.rows.map(r => [r.wait, r.start, r.free, r.queued ?? 0, r.result])).toEqual(expected.rows);
      expect([plan.end, plan.miss]).toEqual([expected.end, expected.miss]);
      expect(plan.success).toBe(expected.end <= task.target && expected.miss === 0);
      return plan.success;
    });
    expect({ n, valid }).toEqual({ n, valid: [task.best] });
    expect(projection(task, task.best).end).toBe(task.target);
    if (n < courseLength && longestReady(task)) wins.push(n + 1);
  }
  expect(wins.slice(0, 3)).toEqual([1, 2, 3]);
  expect(wins.length).toBeLessThanOrEqual(8);
  expect(addSample([1, 0], 3, 4)).toEqual([1, 0, 3]);
  expect(addSample([2], 4, 4)).toEqual([2]);
});

test('общий срок не скрывает опоздание одной пробы. Ровно в срок не считается опозданием', () => {
  const task = labRound(3);
  expect(task.priority).toEqual({ index: 2, deadline: 9 });
  expect(task.target).toBe(26);
  expect(projection(task, [1, 0, 2])).toMatchObject({ end: 22, miss: 11, success: false });
  expect(projection(task, [2, 1, 0])).toMatchObject({ end: 26, miss: 0, success: true });
  const exact = { ...task, priority: { index: 2, deadline: 8 } };
  expect(projection(exact, [2, 1, 0]).success).toBe(true);
  expect(projection({ ...exact, priority: { index: 2, deadline: 7 } }, [2, 1, 0]).success).toBe(false);
  expect(projection(task, [0, 2]).miss).toBe(4);
  expect(projection(task, [0]).miss).toBe(0);
});

test('пятая партия требует другого порядка, шестая учитывает занятый прибор', () => {
  const fifth = labRound(4);
  expect(fifth.target).toBe(20);
  expect(projection(fifth, [0, 1, 2]).end).toBe(21);
  expect(fifth.best).toEqual([1, 2, 0]);
  const sixth = labRound(5);
  expect(sixth.single).toBe(true);
  expect(projection(sixth, [0, 2, 1])).toMatchObject({ end: 18, success: true });
  expect(projection(sixth, [0, 2, 1]).rows.map(r => r.queued ?? 0)).toEqual([0, 1, 4]);
});
