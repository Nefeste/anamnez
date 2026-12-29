import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { Rng } from '../../src/engine/core/rng';
import { observe } from '../../src/engine/med/course';
import { complaintObservations } from '../../src/engine/med/exams';
import { generatePatient } from '../../src/engine/med/generate';
import { evaluatePlan } from '../../src/engine/med/plan';
import { scoreBase, scoreThrift } from '../../src/engine/med/score';
import { T } from '../../src/i18n';
import { DEPARTMENT } from '../../src/state/caseView';
import { createVisit } from '../../src/state/visit';
import { breakdown, firstScore, gradeDetails, gradeSum } from '../../src/ui/case/grades';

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

test('за слабое обоснование теряются три балла. В дне нет исключения «Практиканта»', () => {
  const decision = closed();
  const marks = decision.grades.map(g => ({ ...g, grade: g.key === 'defensibility' ? 'D' as const : 'A' as const }));
  const day = { ...decision, grades: marks };
  const sum = gradeSum(day)!;
  expect([sum.score, sum.max, sum.need, sum.cap]).toEqual([24, 27, 23, false]);
  const total = breakdown(day).at(-1)!;
  const explanation = gradeDetails(day, total).join(' ');
  expect(explanation).toContain('24 из 27');
  expect(explanation).toContain('Обоснованность · D · 0 из 3');
  expect(explanation).not.toContain('Практикант');
  const lenient = { ...day, fullScoring: undefined, lenient: true as const };
  expect(gradeSum(lenient)).toBeUndefined();
  expect(firstScore(lenient)).toBeUndefined();
  expect(firstScore(day)?.total).toMatch(/24 из 27.*A от 23/);
  expect(firstScore(day)?.support).toContain('0 из 3');
  expect(firstScore({ ...day, verdict: 'wrong' })?.total).toContain('не выше C');
  const unsafe = { ...day, grades: day.grades.map(g => g.key === 'safety' ? { ...g, grade: 'D' as const } : g) };
  expect(firstScore(unsafe)?.total).toMatch(/Безопасность D.*не выше C/);
  expect(gradeDetails(lenient, total)).toContain(T.spikes.patient.lenientRule);
}, 30000);

test('сумма совпадает с расчётом игры при всех сочетаниях букв, включая верхнюю границу для опасного ответа', () => {
  const x = closed();
  const letters = ['A', 'B', 'C', 'D'] as const;
  let n = 0;
  for (const accuracy of letters) for (const defensibility of letters) for (const treatment of letters)
    for (const setting of letters) for (const safety of letters) for (const cost of [10, 20, 30, 40]) {
      const verdict = accuracy === 'D' ? 'wrong' : accuracy === 'A' ? 'correct' : 'partly';
      const result = scoreThrift({ accuracy, defensibility, treatment, setting, safety, verdict, lenient: false, notes: [] }, cost, 10);
      const { thrift } = result;
      const values = [accuracy, defensibility, thrift, treatment, setting, safety];
      const sum = gradeSum({ ...x, verdict, grades: x.grades.map((g, i) => ({ ...g, grade: values[i] })) })!;
      const mean = sum.score / 9;
      const given = mean >= 2.5 ? 'A' : mean >= 1.75 ? 'B' : mean >= 1 ? 'C' : 'D';
      const actual = sum.cap && (given === 'A' || given === 'B') ? 'C' : given;
      if (actual !== result.overall) throw new Error(JSON.stringify({ values, sum, result }));
      n++;
    }
  expect(n).toBe(4096);
}, 30000);

test('за день A, за доводы D. Цепочка из итогов не теряет спад и частичное восстановление', () => {
  const day = createVisit(3705885060, { season: 'winter', draw: 'exam', daily: true });
  for (const action of ['hba1c', 'glucose_lab', 'ask_general', 'ask_urinary']) day.act('exam.' + action);
  day.waitForResults();
  day.waitForResults();
  day.chooseDiagnosis('cond.diabetes2_new');
  day.toggleTreatment('tx.lifestyle');
  day.toggleTreatment('tx.metformin');
  day.chooseSetting('home');
  expect(day.view().decision).toBeUndefined();
  day.finish();
  const x = day.view().decision!;
  const summary = firstScore(x)!;
  expect(x.overall).toBe('A');
  expect(x.grades.find(g => g.key === 'defensibility')?.grade).toBe('D');
  expect(summary.total).toMatch(/24 из 27.*A от 23/);
  expect(summary.support).toContain('0 из 3');
  expect(summary.trail).toBe('Уверенность · 23\u00a0% → 2\u00a0% → 20\u00a0%');
  expect(firstScore({ ...x, verdict: 'wrong' })?.trail).toBeUndefined();
  expect(firstScore({ ...x, fullScoring: undefined })).toBeUndefined();
  expect(firstScore({ ...x, overall: 'D' })?.trail).toBeUndefined();
  expect(firstScore({ ...x, timeline: x.timeline.slice(0, -1) })?.trail).toBeUndefined();
  expect(firstScore({ ...x, timeline: [] })?.trail).toBeUndefined();
  const broken = x.timeline.map((p, i) => i === 2 ? { ...p, chosenPct: undefined } : p);
  expect(firstScore({ ...x, timeline: broken })?.trail).toBeUndefined();
  const point = x.timeline[0];
  const small = { ...point, chosenPct: 0, chosenSmall: true as const };
  const near = { ...point, chosenPct: 24 };
  expect(firstScore({ ...x, timeline: [near, small, small], confidence: 0.009 })?.trail)
    .toBe('Уверенность · 24\u00a0% → <1\u00a0%');
  expect(firstScore({ ...x, timeline: [near, near], confidence: 0.2499 })?.trail).toBeUndefined();
  expect(firstScore({ ...x, timeline: [small, near], confidence: 0.2499 })?.trail)
    .toBe('Уверенность · <1\u00a0% → 24\u00a0%');
}, 30000);
