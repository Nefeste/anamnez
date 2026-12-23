import { expect, test } from 'bun:test';
import { examsByAction } from '../../src/state/caseView';
import { openQuestions, shiftOf } from '../../src/state/leads';
import { createVisit } from '../../src/state/visit';

test('сравнение работает только по видимой карте, без списания и запретных расспросов', () => {
  const a = createVisit(2);
  const v = a.view();
  const leads = openQuestions(v);
  expect(leads.length).toBeGreaterThan(0);
  expect(a.view()).toBe(v);
  expect(new Set(leads.map(q => q.exam)).size).toBe(leads.length);
  const exam = leads[0].exam;
  expect(examsByAction(v.portrait).ask).toContain(exam);
  expect(openQuestions({ ...v, hints: [] })).toEqual([]);
  expect(openQuestions({ ...v, challenges: ['mute'] })).toEqual([]);
  expect(openQuestions({ ...v, away: 'away' })).toEqual([]);
  expect(openQuestions({ ...v, finishing: true })).toEqual([]);
  expect(openQuestions({ ...v, unavailable: { [exam]: 'X' } }).map(q => q.exam)).not.toContain(exam);
  expect(openQuestions({ ...v, focus: [exam], minutes: { [exam]: 9 } })).toEqual([{ ...leads[0], minutes: 9 }]);
  a.act(exam);
  a.act(exam);
  expect(a.view().minutesSpent).toBe(leads[0].minutes);
  expect(openQuestions(a.view()).map(q => q.exam)).not.toContain(exam);
});

test('версия ушла из списка — не подставляем ноль. Словесная шкала остаётся словесной', () => {
  const h = { id: 'a', name: 'A', outOf10: 4 };
  expect(shiftOf(h, [])).toBeUndefined();
  expect(shiftOf(h, [{ ...h, outOf10: 2 }])).toEqual([4, 2]);
  expect(shiftOf({ ...h, word: 'A' }, [{ ...h, word: 'B' }])).toEqual(['A', 'B']);
  expect(shiftOf({ ...h, word: 'A' }, [h])).toBeUndefined();
});

test('на 100 разных пациентах предложение ведёт к выполнимому вопросу и не выдаёт ответ', () => {
  let possible = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const a = createVisit(seed);
    const v = a.view();
    const leads = openQuestions(v);
    const q = leads[0];
    if (!q) continue;
    possible++;
    expect(leads.length).toBeLessThanOrEqual(2);
    expect(Object.keys(q).sort()).toEqual(['exam', 'finding', 'minutes']);
    a.act(q.exam);
    expect(a.view().groups[0]?.exam).toBe(q.exam);
    expect(a.view().minutesSpent).toBe(q.minutes);
  }
  expect(possible).toBeGreaterThan(0);
}, 90000);
