import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { Rng } from '../../src/engine/core/rng';
import { observe } from '../../src/engine/med/course';
import { complaintObservations } from '../../src/engine/med/exams';
import { generatePatient } from '../../src/engine/med/generate';
import { evaluatePlan } from '../../src/engine/med/plan';
import { scoreBase } from '../../src/engine/med/score';
import { T } from '../../src/i18n';
import { DEPARTMENT } from '../../src/state/caseView';
import { createVisit } from '../../src/state/visit';
import { breakdown, gradeDetails } from '../../src/ui/case/grades';

const seed = 2845749426;
function closed() {
  const v = createVisit(seed, { season: 'winter' });
  for (const exam of ['ask_onset', 'ask_abdomen', 'abdomen_palpation', 'egd']) v.act('exam.' + exam);
  v.waitForResults();
  v.chooseDiagnosis('cond.dyspepsia_functional');
  v.toggleTreatment('tx.ppi');
  v.finish();
  return v.view().decision!;
}

test('день 23.12.2026. Объяснения различают верный диагноз, итог A и уверенность C', () => {
  const x = closed();
  const all = breakdown(x);
  expect(all.map(m => m.key)).toEqual(['accuracy', 'defensibility', 'thrift', 'treatment', 'setting', 'safety', 'overall']);
  const mark = all[1];
  expect(x.overall).toBe('A');
  expect(all[0].grade).toBe('A');
  expect(mark.grade).toBe('C');
  expect(x.outOf10).toBe(3);
  expect(x.referenceSolved).toBe(false);
  const words = gradeDetails(x, mark).join(' ');
  for (const key of ['Пальпация живота', '1 → 3', 'Для B нужно набрать 50\u00a0%', '90\u00a0%', 'при повторе']) expect(words).toContain(key);
  for (const m of all) {
    expect(gradeDetails(x, m).length).toBeGreaterThan(0);
    expect(gradeDetails(x, m).join(' ')).not.toContain('undefined');
  }
  const withTarget = breakdown({ ...x, targets: { grade: 'D', lines: ['тест'] } });
  expect(gradeDetails(x, withTarget[6])).toContain('тест');
}, 30000);

test('буквы сверены с движком. Ни одна граница не сдвинута округлением короткой шкалы', () => {
  const x = closed();
  const patient = generatePatient(db, seed, { department: DEPARTMENT, season: 'winter' });
  const draft = { treatments: [], setting: 'home' as const };
  const plan = evaluatePlan(db, patient, draft, complaintObservations(patient), { done: [] });
  const outcome = observe(db, patient, draft, plan, Rng.seeded(seed));
  for (const [confidence, expected, whole] of [
    [0, 'D', 0], [0.24999, 'D', 24], [0.25, 'C', 25], [0.49999, 'C', 49],
    [0.5, 'B', 50], [0.74999, 'B', 74], [0.75, 'A', 75], [1, 'A', 100],
  ] as const) {
    const score = scoreBase({ confidence, plan, outcome, verdict: 'correct', redFlags: [], cost: 0, selfLimiting: false });
    expect(score.defensibility).toBe(expected);
    const actual = { ...x, confidence, outOf10: Math.round(10 * confidence), referenceSolved: true };
    const mark = { ...x.grades[1], grade: score.defensibility };
    const message = gradeDetails(actual, mark).join(' ');
    expect(message).toContain(`— ${whole}\u00a0%`);
    expect(message).not.toContain('не достиг своей цели');
    expect(T.spikes.patient.bands[expected].replaceAll('\u00a0', ' ')).toBe(
      { A: 'от 75 %', B: 'от 50 %', C: 'от 25 %', D: 'до 25 %' }[expected],
    );
  }
}, 30000);
