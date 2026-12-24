import { expect, test } from 'bun:test';
import type { Line } from '../../src/state/caseView';
import { gradeDetails } from '../../src/ui/case/grades';
import { createVisit } from '../../src/state/visit';
import { changesFor, remainingChecks, visitChanges } from '../../src/ui/case/changes';
import { splitReadings } from '../../src/ui/case/splitReadings';

const patient = () => createVisit(3705885060, { season: 'winter', draw: 'exam' });

test('подтверждение верного диагноза доступно только после решения и не подменяет выбор', () => {
  const v = patient();
  for (const id of ['ask_onset', 'ask_complaints', 'ask_general', 'ask_back']) v.act('exam.' + id);
  v.chooseDiagnosis('cond.gastritis_hp');
  expect(v.view().correctHypothesis).toBeUndefined();
  expect(remainingChecks(v.view(), true)).toEqual([]);
  const plan = v.view().draft;
  v.finish();
  const c = v.view();
  expect(c.correctHypothesis?.id).toBe(c.decision?.truth);
  expect(c.reviewHypothesis?.id).toBe('cond.gastritis_hp');
  expect(remainingChecks(c).slice(0, 2)).toEqual(['exam.hp_stool', 'exam.egd']);
  expect(remainingChecks(c, true)[0]).toBe('exam.hba1c');
  expect(remainingChecks(c, true)).not.toContain('exam.hp_stool');
  expect(remainingChecks({ ...c, unavailable: { 'exam.hba1c': 'закрыто' } }, true)).not.toContain('exam.hba1c');
  expect(remainingChecks(c, true)).not.toContain('exam.ask_general');
  expect(c.draft).toEqual(plan);
  expect(c.differential.length).toBe(0);
  expect(c.decision?.verdict).toBe('wrong');
}, 30000);

test('обе вкладки сверяют одно измерение со своими долями, сделанное не предлагают повторно', () => {
  const v = patient();
  v.act('exam.hba1c');
  v.waitForResults();
  v.chooseDiagnosis('cond.gastritis_hp');
  v.finish();
  const c = v.view();
  const step = visitChanges(c)[1];
  const second = changesFor(c, undefined, true).find(r => r.exam === 'exam.hba1c')!;
  expect(second.result).toContain('11,1');
  expect(step.truthBefore).toBe(second.before);
  expect(step.truthPct).toBe(second.after);
  expect(step.after).not.toBe(second.after);
  expect(remainingChecks(c, true)).not.toContain('exam.hba1c');
  const same = patient();
  same.chooseDiagnosis('cond.diabetes2_new');
  same.finish();
  expect(same.view().correctHypothesis).toBeUndefined();
}, 30000);

test('число показано один раз, его пороги раскрываются без потерь. Положительное и одиночное не скрываются', () => {
  const v = patient();
  v.act('exam.glucometer');
  const rows = v.view().groups[0].lines;
  const { main, more } = splitReadings(rows);
  expect(main.map(x => x.f)).toEqual(['lab.glucose_high']);
  expect(more.map(x => x.f)).toEqual(['lab.glucose_14', 'lab.glucose_35']);
  expect([...main, ...more]).toEqual(rows);
  expect(splitReadings(more)).toEqual({ main: more, more: [] });
  const positive: Line = { ...more[0], shown: true };
  expect(splitReadings([...main, positive]).main).toContain(positive);
});

test('в объяснении буквы остаётся проверка из карточки версии даже при более сильном ответе', () => {
  const v = patient();
  for (const id of ['hba1c', 'glucose_lab', 'ask_urinary', 'ask_general']) v.act('exam.' + id);
  v.waitForResults();
  v.waitForResults();
  v.chooseDiagnosis('cond.diabetes2_new');
  v.finish();
  const d = v.view().decision!;
  const reasons = gradeDetails(d, d.grades.find(g => g.key === 'defensibility')!).join(' ');
  expect(reasons).toMatch(/Глюкоза крови натощак · 23 → 2/);
  expect(reasons).toMatch(/Гликированный гемоглобин · 2 → 20/);
}, 30000);
