import { expect, test } from 'bun:test';
import { stepTaps } from '../../src/ui/rounds/stepTaps';

test('быстрый выбор второй версии остаётся доступным сразу после вопроса', () => {
  const accept = stepTaps();
  expect(accept({ x: 180, y: 652, at: 6041 })).toBe(true);
  expect(accept({ x: 180, y: 699, at: 6227 })).toBe(true);
  expect(accept({ x: 180, y: 699, at: 6290 })).toBe(false);
  expect(accept({ x: 180, y: 699, at: 6650 })).toBe(true);
});

test('под пальцем появился другой шаг. Повтор и небольшой сдвиг не закрывают разбор', () => {
  const accept = stepTaps();
  expect(accept({ x: 265, y: 708, at: 16977 })).toBe(true);
  expect(accept({ x: 265, y: 708, at: 17027 })).toBe(false);
  expect(accept({ x: 241, y: 708, at: 17386 })).toBe(false);
  expect(accept({ x: 216, y: 708, at: 17387 })).toBe(true);
  expect(accept({ x: 216, y: 708, at: 5 })).toBe(true);
  expect(stepTaps()({ x: 216, y: 708, at: 5 })).toBe(true);
});

test('переход от проверки проб к итогу. Время второго события в Chromium оказалось на 3 мс раньше первого', () => {
  const accept = stepTaps();
  expect(accept({ x: 265, y: 581, at: 34214 })).toBe(true);
  expect(accept({ x: 265, y: 581, at: 34211 })).toBe(false);
  expect(accept({ x: 265, y: 581, at: 34571 })).toBe(true);
  expect(accept({ x: 180, y: 581, at: 34568 })).toBe(true);
  expect(accept({ x: 180, y: 581, at: 34208 })).toBe(true);
});

test('вызов без координат не теряется', () => {
  const accept = stepTaps();
  for (const at of [0, 60, 100]) expect(accept({ x: 0, y: 0, at })).toBe(true);
  expect(accept({ x: NaN, y: NaN, at: 101 })).toBe(true);
});
