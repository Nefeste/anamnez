import { expect, test } from 'bun:test';
import { addSample, labTask, lastSamples, lotCount, plans, schedule } from '../../src/state/lab';

test('все три результата на пятнадцатой минуте. Никто не ждёт дольше остальных', () => {
  const { samples, best, target } = labTask(1);
  const plan = schedule(samples, best);
  expect(target).toBe(15);
  expect(lastSamples(plan)).toEqual(best);
  expect(lastSamples(schedule(samples, []))).toEqual([]);
});

test('первая очередь. Пока вы готовите вторую и третью пробы, лаборатория продолжает первую', () => {
  const { samples, target } = labTask(0);
  expect(target).toBe(17);
  expect(schedule(samples, [1, 2, 0])).toEqual({
    free: 12,
    end: 17,
    rows: [
      { i: 1, wait: 0, start: 0, free: 3, result: 14 },
      { i: 2, wait: 0, start: 3, free: 8, result: 17 },
      { i: 0, wait: 0, start: 8, free: 12, result: 16 },
    ],
  });
  expect(schedule(samples, [0, 2, 1]).end).toBe(23);
  expect(schedule(samples, [])).toEqual({ rows: [], free: 0, end: 0 });
});

test('проверка каждой перестановки поминутно, в том числе на повторном прохождении с другими кнопками', () => {
  let needToWait = false;
  for (let n = 0; n < lotCount * 3; n++) {
    const { samples, target, best } = labTask(n);
    const totals = plans.map(plan => {
      let free = 0;
      const results = plan.map(i => {
        const item = samples[i];
        while (free < item.ready) { needToWait = true; free++; }
        for (let m = 0; m < item.work; m++) free++;
        return free + item.lab;
      });
      const projection = schedule(samples, plan);
      expect(projection.rows.map(r => r.result)).toEqual(results);
      expect(projection.end).toBe(Math.max(...results));
      expect(lastSamples(projection)).toEqual(plan.filter((_, i) => results[i] === Math.max(...results)));
      return projection.end;
    });
    expect(target).toBe(Math.min(...totals));
    expect(totals.filter(t => t === target).length).toBe(1);
    expect(schedule(samples, best).end).toBe(target);
    expect(Math.max(...totals) - target).toBeGreaterThanOrEqual(4);
  }
  expect(needToWait).toBe(true);
});

test('двойное нажатие, некорректный номер, отмена и повтор', () => {
  const first = addSample([], 1);
  expect(addSample(first, 1)).toBe(first);
  expect(addSample(first, -1)).toBe(first);
  expect(addSample(first, 3)).toBe(first);
  expect(addSample(first, 0.5)).toBe(first);
  expect(addSample(first.slice(0, -1), 1)).toEqual(first);
});
