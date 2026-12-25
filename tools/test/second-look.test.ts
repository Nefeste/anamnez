import { test, expect } from 'bun:test';
import { interviewEvidence, interviewFacts } from '../../src/state/answerScope';
import { attemptOf } from '../../src/state/daily';
import { createVisit } from '../../src/state/visit';
import { lineMark } from '../../src/ui/case/marks';
import { historyReply } from '../../src/ui/case/reply';
import { rowsToShow } from '../../src/ui/position';
import { checkAim, supportAim, targetOf } from '../../src/state/replay';
import type { AttemptSummary } from '../../src/state/caseView';

test('только противоречивая пара. При согласии, без общего вопроса и при двух отрицаниях метки нет', () => {
  for (const f of ['hx.angina_progressive', 'hx.angina_low_threshold']) {
    const detail = { f, shown: true };
    const parent = { f: 'sym.chest_pain_exertion', shown: false };
    for (const rows of [[detail, parent], [parent, detail]]) {
      const evidence = interviewEvidence(rows);
      expect(evidence.disputed).toEqual(new Set([f, parent.f]));
      expect(rows.filter(evidence.keep)).toEqual(rows);
    }
    for (const rows of [[detail], [parent], [{ ...detail, shown: false }, parent], [detail, { ...parent, shown: true }]]) {
      expect(interviewEvidence(rows).disputed.size).toBe(0);
    }
  }
});

test('проверка 9.1. Обе фразы есть до решения. Нет отметки о настоящем ответе или выбранного диагноза', () => {
  const visit = createVisit(3705885060, { season: 'winter', draw: 'exam' });
  for (const exam of ['ask_onset', 'ask_complaints', 'ask_chest_pain']) visit.act('exam.' + exam);
  const before = visit.view();
  const g = before.groups[0];
  const pair = g.lines.filter(l => l.conflictingReply);
  expect(pair.map(l => l.f).sort()).toEqual(['hx.angina_low_threshold', 'sym.chest_pain_exertion']);
  expect(pair.map(l => lineMark(l).state)).toEqual(['unknown', 'unknown']);
  expect(pair.filter(l => l.shown)).toHaveLength(1);
  expect(historyReply(g.lines).said.slice(0, 2).every(l => l.conflictingReply)).toBe(true);
  expect(interviewFacts(pair)).toHaveLength(2);
  expect(before.decision).toBeUndefined();
  expect(before.correctHypothesis).toBeUndefined();
  expect(before.groups.slice(1).some(group => group.lines.some(l => l.conflictingReply))).toBe(false);
  visit.toggleHypothesis('cond.angina_stable');
  const after = visit.view();
  expect(after.minutesSpent).toBe(before.minutesSpent);
  expect(after.money).toBe(before.money);
  expect(after.draft.diagnosis).toBeUndefined();
  expect(after.hints).toEqual(before.hints);
  const [h] = after.differential;
  const related = [...h.pro, ...h.con].filter(e => pair.some(line => line.f === e.f));
  expect(related.length).toBeGreaterThan(0);
  expect(related.every(e => e.state === 'unknown')).toBe(true);
});

test('после отправки бланка видимый штамп не теряется. Соседи вместе, при пустом фильтре без сдвига', () => {
  const first = { y: 100, height: 70 };
  const second = { y: 190, height: 70 };
  const last = { y: 930, height: 70 };
  expect(rowsToShow([], 0, 240)).toBeUndefined();
  expect(rowsToShow([first], 0, 0)).toBeUndefined();
  expect(rowsToShow([first, last], 805, 240)).toBeUndefined();
  expect(rowsToShow([last, first], 805, 240)).toBeUndefined();
  expect(rowsToShow([first, last], 40, 240)).toBeUndefined();
  expect(rowsToShow([first, last], 400, 240)).toEqual(last);
  expect(rowsToShow([first, second], 100, 160)).toBeUndefined();
  expect(rowsToShow([second, first], 190, 160)).toEqual({ y: 100, height: 160 });
  expect(rowsToShow([first], 175, 240)).toEqual(first);
});

test('на один пункт ниже порога один вариант. При двух ещё можно улучшить процент без смены буквы', () => {
  const point: AttemptSummary = { verdict: 'correct', money: 900, minutes: 101, treatment: 'A', safety: 'A', overall: 'A',
    confidence: 24, support: 'D' };
  for (const [support, threshold, grade] of [['D', 25, 'C'], ['C', 50, 'B'], ['B', 75, 'A']] as const) {
    const one = { ...point, confidence: threshold - 1, support };
    const two = { ...one, confidence: threshold - 2 };
    expect(supportAim(one, false)).toEqual({ aim: 'grade', separate: false });
    expect(supportAim(one, true)).toEqual(supportAim(one, false));
    expect(supportAim(two, false)).toEqual({ aim: 'support', separate: true });
    expect(supportAim(two, true)).toEqual({ aim: 'grade', separate: true });
    expect(checkAim('support', two, one)).toBe('met');
    expect(checkAim('grade', two, one)).toBe('missed');
    expect(checkAim('grade', one, { ...one, confidence: threshold, support: grade })).toBe('met');
    expect(targetOf(supportAim(one, false).aim, one)).toContain(grade);
  }
  expect(supportAim({ ...point, confidence: 98, support: 'A' }, true)).toEqual({ aim: 'support', separate: false });
});

test('после ошибки и трёх назначений на повторе до C остаётся один пункт', () => {
  const visit = createVisit(3705885060, { season: 'winter', draw: 'exam' });
  for (const exam of ['hba1c', 'glucose_lab', 'urine_dipstick', 'ask_general', 'ask_complaints']) visit.act('exam.' + exam);
  while (visit.view().pending.length) visit.waitForResults();
  visit.chooseDiagnosis('cond.diabetes2_new');
  visit.toggleTreatment('tx.lifestyle');
  visit.toggleTreatment('tx.metformin');
  visit.finish();
  const done = attemptOf(visit.view())!;
  expect(done).toMatchObject({ minutes: 95, money: 750, support: 'D', confidence: 24 });
  expect(supportAim(done, false)).toEqual({ aim: 'grade', separate: false });
}, 30000);
