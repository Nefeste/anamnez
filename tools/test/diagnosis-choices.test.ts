import { expect, test } from 'bun:test';
import { createVisit } from '../../src/state/visit';
import { diagnosisChoices } from '../../src/ui/case/diagnosisChoices';

test('врач добавил две версии из подсказок. В решении каждая встречается один раз, исходные данные целы', () => {
  const visit = createVisit(3705885060, { season: 'winter', draw: 'exam' });
  visit.act('exam.ask_onset');
  visit.act('exam.ask_general');
  const start = visit.view();
  const ids = start.hints.slice(0, 2).reverse().map(h => h.id);
  expect(ids.length).toBe(2);
  for (const key of ids) visit.toggleHypothesis(key);
  const current = visit.view();
  const all = start.diagnoses.flatMap(g => g.items.map(t => t.id));
  const before = current.diagnoses.map(g => [...g.items]);
  for (const view of [start, current, { ...current, hints: [] }, { ...current, hints: [], differential: [] }]) {
    const { row, hints, groups } = diagnosisChoices(view);
    const offered = [...row, ...hints, ...groups.flatMap(g => g.items)].map(c => c.id);
    expect(new Set(offered)).toEqual(new Set(all));
    expect(offered.length).toBe(all.length);
    expect(groups.every(g => g.items.length > 0)).toBe(true);
  }
  const { row, hints } = diagnosisChoices(current);
  expect(row.map(h => h.id)).toEqual(ids);
  expect(hints).toEqual(start.hints.slice(2));
  expect(current.diagnoses.map(g => g.items)).toEqual(before);
  expect(current.minutesSpent).toBe(start.minutesSpent);
});

test('поиск диагноза ограничен вариантами врача, не подменяет выбор и не дублирует его в подсказках', () => {
  const visit = createVisit(3705885060, { season: 'winter', draw: 'exam' });
  visit.act('exam.glucose_lab');
  visit.waitForResults();
  const view = visit.view();
  const ids = (choices: ReturnType<typeof diagnosisChoices>) =>
    [...choices.row, ...choices.hints, ...choices.groups.flatMap(g => g.items)].map(item => item.id);
  const diagnosis = 'cond.diabetes2_new';
  const words = '  2   ДИАБет  Сах  ';
  expect(ids(diagnosisChoices(view, words))).toEqual([diagnosis]);
  expect(diagnosisChoices(view, '   ')).toEqual(diagnosisChoices(view));
  expect(diagnosisChoices(view, 'абракадабра')).toEqual({ row: [], hints: [], groups: [] });
  expect(ids(diagnosisChoices({ ...view, differential: [], hints: [], diagnoses: [] }, words))).toEqual([]);
  visit.toggleHypothesis(diagnosis);
  const withRow = visit.view();
  const found = diagnosisChoices(withRow, words);
  expect(found.row.map(item => item.id)).toEqual([diagnosis]);
  expect(ids(found)).toEqual([diagnosis]);
  expect(withRow.draft.diagnosis).toBeUndefined();
  expect(withRow.minutesSpent).toBe(view.minutesSpent);
  visit.chooseDiagnosis(diagnosis);
  expect(ids(diagnosisChoices(visit.view(), 'не совпадает'))).toEqual([]);
  expect(visit.view().draft.diagnosis).toBe(diagnosis);
  expect(visit.view().money).toBe(view.money);
});
