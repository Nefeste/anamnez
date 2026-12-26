import { expect, test } from 'bun:test';
import { tapeKey, tapeMemory } from '../../src/ui/case/tapeMemory';

test('копия ЭКГ подходит только к той же записи, ширине и плотности экрана', () => {
  const cache = tapeMemory();
  const key = tapeKey(73, { rate: 98 }, 280, 1);
  expect(cache.read(key)).toBeUndefined();
  cache.save(key, 'abc');
  expect(cache.read(tapeKey(73, { rate: 98 }, 280, 1))).toBe('data:image/png;base64,abc');
  for (const other of [
    tapeKey(74, { rate: 98 }, 280, 1),
    tapeKey(73, { rate: 99 }, 280, 1),
    tapeKey(73, { rate: 98, lowVoltage: true }, 280, 1),
    tapeKey(73, { rate: 98 }, 300, 1),
    tapeKey(73, { rate: 98 }, 280, 2),
  ]) expect(cache.read(other)).toBeUndefined();
});

test('одна запись, пустой рисунок не хранится, отказ не стирает более новую ленту', () => {
  const cache = tapeMemory();
  cache.save('first', '');
  expect(cache.read('first')).toBeUndefined();
  cache.save('first', 'x');
  cache.save('second', 'y');
  expect(cache.read('first')).toBeUndefined();
  cache.forget('first');
  expect(cache.read('second')).toBe('data:image/png;base64,y');
  cache.forget('second');
  expect(cache.read('second')).toBeUndefined();
});
