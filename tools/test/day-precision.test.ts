import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { generatePatient } from '../../src/engine/med/generate';
import { displayedConfidence, makeCaseView } from '../../src/state/caseView';
import { attemptOf } from '../../src/state/daily';
import { createVisit } from '../../src/state/visit';
import { estimateText } from '../../src/state/replay';
import { shiftOf } from '../../src/state/leads';
import { T } from '../../src/i18n';

const seed = 3705885060;
const id = 'cond.diabetes2_new';
const first = ['ask_onset', 'ask_tick', 'ask_general', 'ask_complaints', 'vitals', 'glucometer', 'cbc',
  'ecg', 'ask_chest_pain', 'wait', 'wait', 'ask_back', 'ask_abdomen'];
const next = ['ask_onset', 'ask_complaints', 'ask_general', 'ask_abdomen'];

function run(steps: readonly string[], daily = true) {
  const visit = createVisit(seed, { season: 'winter', draw: 'exam', ...(daily ? { daily: true } : {}) });
  for (const step of steps) {
    if (step === 'wait') visit.waitForResults();
    else visit.act('exam.' + step);
  }
  return visit;
}

test('параметры выбора в смене не получают проценты «Случая дня», даже при ошибке вызывающего кода', () => {
  const patient = generatePatient(db, 41, { department: 'dept.therapy', season: 'winter' });
  const base = {
    version: 0, patient, clock: 600, minutesSpent: 0, money: 0, step: 0, arrived: [], pending: [], meanwhile: [], done: [],
    draft: { diagnosis: id, treatments: [], setting: 'home' as const, hypotheses: [id] },
  };
  const withoutVisit = makeCaseView({ ...base, daily: true });
  expect(withoutVisit.draftEstimate).toBeUndefined();
  for (const difficulty of ['trainee', 'student', 'resident', 'doctor'] as const) {
    const v = makeCaseView({ ...base, single: true, daily: true, difficulty });
    expect(v.draftEstimate).toBeUndefined();
    expect(v.hints.every(h => !h.estimate)).toBe(true);
    expect(v.differential.every(h => !h.estimate)).toBe(true);
    if (difficulty === 'resident') {
      expect(v.hints.length).toBeGreaterThan(0);
      expect(v.hints.every(h => h.word)).toBe(true);
    }
    if (difficulty === 'doctor') expect(v.hints).toEqual([]);
  }
});

test('одинаковые 5 из 10, разные стороны порога B. Подсказка, свой ряд, выбор и результат сходятся', () => {
  const selected = [];
  for (const [actions, percent, letter] of [[first, 48, 'C'], [next, 52, 'B']] as const) {
    const visit = run(actions);
    const initial = visit.view();
    const hint = initial.hints.find(h => h.id === id)!;
    selected.push(hint);
    expect(initial.minutesSpent).toBe(actions === first ? 66 : 10);
    expect(initial.money).toBe(actions === first ? 800 : 0);
    expect(hint.outOf10).toBe(5);
    expect(hint.estimate).toEqual({ confidence: percent });
    expect(initial.correctHypothesis).toBeUndefined();
    expect(initial.draftEstimate).toBeUndefined();
    expect(initial.decision).toBeUndefined();
    visit.toggleHypothesis(id);
    expect(visit.view().differential[0].estimate).toEqual(hint.estimate);
    visit.chooseDiagnosis(id);
    expect(visit.view().draftEstimate).toEqual(hint.estimate);
    expect(estimateText(visit.view().draftEstimate!)).toContain(letter);
    expect(visit.view().money).toBe(initial.money);
    expect(visit.view().minutesSpent).toBe(initial.minutesSpent);
    visit.finish();
    expect(attemptOf(visit.view())).toMatchObject({ confidence: percent, support: letter });
    expect(visit.view().draftEstimate).toBeUndefined();
  }
  expect(shiftOf(selected[0], [selected[1]])).toEqual([48, 52]);
  expect(shiftOf(selected[1], [selected[0]])).toEqual([52, 48]);
}, 60000);

test('до завершения известна только уверенность в выбранной версии. В обычном приёме остаётся прежняя шкала', () => {
  const daily = run(next);
  const ordinary = run(next, false);
  const other = 'cond.angina_stable';
  for (const visit of [daily, ordinary]) {
    visit.chooseDiagnosis(other);
    visit.toggleHypothesis(other);
  }
  const view = daily.view();
  const old = ordinary.view();
  expect(old.draftEstimate).toBeUndefined();
  expect(old.hints.every(h => h.estimate === undefined)).toBe(true);
  expect(old.differential[0].estimate).toBeUndefined();
  expect(view.hints.map(({ estimate: _, ...h }) => h)).toEqual(old.hints);
  expect(view.draftEstimate).toBeDefined();
  expect(view.draftEstimate).toEqual(view.differential[0].estimate);
  expect(view.correctHypothesis).toBeUndefined();
  expect(view.decision).toBeUndefined();
  daily.finish();
  ordinary.finish();
  expect(daily.view().decision!.verdict).not.toBe('correct');
  expect(attemptOf(daily.view())!.confidence).toBe(view.draftEstimate!.confidence);
  expect(attemptOf(daily.view())).toEqual(attemptOf(ordinary.view()));
}, 30000);

test('нет скачка через порог при округлении. Малая доля отличается от нуля', () => {
  for (const [p, grade] of [[0.2499, 'D'], [0.25, 'C'], [0.4999, 'C'], [0.5, 'B'], [0.7499, 'B'], [0.75, 'A']] as const) {
    expect(estimateText(displayedConfidence(p))).toContain(grade);
  }
  expect(T.daily.percent(displayedConfidence(0))).toBe('0\u00a0%');
  expect(T.daily.percent(displayedConfidence(0.003))).toBe('<1\u00a0%');
  expect(T.daily.percent(displayedConfidence(1))).toBe('100\u00a0%');
});
