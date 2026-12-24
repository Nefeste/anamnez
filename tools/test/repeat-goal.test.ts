import { expect, test } from 'bun:test';
import type { AttemptSummary } from '../../src/state/caseView';
import { availableAims, checkAim, targetOf } from '../../src/state/replay';
import { createVisit } from '../../src/state/visit';
import { biggestSwings, visitChanges } from '../../src/ui/case/changes';
import { gradeDetails } from '../../src/ui/case/grades';
import { T } from '../../src/i18n';

const before: AttemptSummary = { verdict: 'correct', confidence: 26, money: 800, minutes: 94, treatment: 'A', safety: 'A', support: 'C', overall: 'A' };

test('личная цель требует верного ответа, не поощряет экономию за счёт лечения и не засчитывает ничью', () => {
  expect(availableAims(before)).toEqual(['support', 'time', 'money']);
  expect(availableAims({ ...before, money: 0, minutes: 0, confidence: 100 })).toEqual([]);
  expect(availableAims({ ...before, verdict: 'partly' })).toEqual(['diagnosis']);
  expect(checkAim('support', before, before)).toBe('missed');
  expect(checkAim('support', before, { ...before, confidence: 27 })).toBe('met');
  expect(checkAim('diagnosis', { ...before, verdict: 'wrong' }, before)).toBe('met');
  const next = { ...before, money: 650, minutes: 95 };
  expect(checkAim('money', before, next)).toBe('met');
  expect(checkAim('time', before, next)).toBe('missed');
  expect(checkAim('time', before, { ...next, minutes: 93 })).toBe('met');
  expect(checkAim('money', before, { ...next, safety: 'B' })).toBe('quality');
  expect(checkAim('money', before, { ...next, treatment: 'D' })).toBe('quality');
  expect(checkAim('money', before, { ...next, verdict: 'wrong' })).toBe('diagnosis');
});

test('во время расспроса не призываем экономить уже потраченное, включая точное равенство', () => {
  const at = { minutesSpent: 94, money: 800 };
  expect(targetOf('time', before, { ...at, minutesSpent: 93 })).toBe(targetOf('time', before));
  expect(targetOf('money', before, { ...at, money: 799 })).toBe(targetOf('money', before));
  expect(targetOf('time', before, at)).not.toBe(targetOf('time', before));
  expect(targetOf('money', before, at)).not.toBe(targetOf('money', before));
  expect(targetOf('time', before, { ...at, minutesSpent: 104 })).toContain('104');
  expect(targetOf('money', before, { ...at, money: 850 })).toContain('850');
  expect(targetOf('support', before, at)).toBe(targetOf('support', before));
  expect(targetOf('diagnosis', before, at)).toBe(targetOf('diagnosis', before));
});

test('два анализа. Порядок прихода, фактические значения и процент выбранной версии совпадают', () => {
  const v = createVisit(3705885060, { season: 'winter' });
  for (const e of ['hba1c', 'glucose_lab', 'ask_urinary', 'ask_general']) v.act('exam.' + e);
  expect(visitChanges(v.view())).toEqual([]);
  v.waitForResults();
  v.waitForResults();
  v.chooseDiagnosis('cond.diabetes2_new');
  v.finish();
  const c = v.view();
  const d = c.decision!;
  const steps = visitChanges(c);
  expect(steps[2].details[0].f).toBe('sym.polyuria');
  const sugars = steps.slice(-2);
  expect(sugars.map(s => s.exam)).toEqual(['exam.glucose_lab', 'exam.hba1c']);
  expect(sugars[0].summaryCount).toBe(1);
  expect(sugars[0].delta).toBeLessThan(0);
  expect(sugars[1].delta).toBeGreaterThan(0);
  expect(sugars[0].details[0].f).toBe('lab.glucose_high');
  expect(sugars[1].details[0].text).toContain('11,1');
  expect(sugars[1].before).toBe(sugars[0].after);
  expect(sugars[1].after).toBe(Math.floor(d.confidence * 100));
  const swings = biggestSwings(d.timeline);
  expect(swings.map(s => s.index)).toEqual(sugars.map(s => s.i));
  const explanation = gradeDetails(d, d.grades.find(g => g.key === 'defensibility')!).join(' ');
  for (const p of swings) expect(explanation).toContain(T.spikes.patient.changedBy(p.label, p.before, p.after));
  expect(visitChanges({ ...c, groups: c.groups.slice(1) }).at(-1)?.details).toEqual([]);
});
