import { expect, test } from 'bun:test';
import type { AttemptSummary } from '../../src/state/caseView';
import { availableAims, canChooseAim, careChange, checkAim, costChange, nextGrade, pastTarget, targetOf } from '../../src/state/replay';
import { attemptOf } from '../../src/state/daily';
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

test('личная цель и следующий ориентир не переезжают при смене вкладки', () => {
  const a = { ...before, confidence: 43, money: 1700, minutes: 175 };
  const b = { ...before, confidence: 74, support: 'B' as const, money: 500, minutes: 95 };
  expect(checkAim('support', a, b)).toBe('met');
  expect(pastTarget('support', a)).toContain('43\u00a0%');
  expect(pastTarget('time', a)).toContain('175\u00a0мин');
  expect(pastTarget('money', a)).toContain(T.common.rub(1700));
  expect(pastTarget('diagnosis', a)).toContain('верный диагноз');
  expect(targetOf('support', b)).toContain('74\u00a0%');
  expect(T.spikes.patient.supportRule[b.support]).toContain('Для A нужно набрать 75\u00a0%');
  expect(T.spikes.patient.notCertain).toMatch(/Виртуальный врач.*поставить верный диагноз.*90\s%/);
});

test('в примере врача показаны его диагноз и порядок проверок, пороги и оценка игрока прежние', () => {
  const play = (actions: string[], extra: boolean) => {
    const v = createVisit(3705885060, { season: 'winter', draw: 'exam' });
    for (const a of actions) {
      if (a === 'wait') v.waitForResults();
      else v.act('exam.' + a);
    }
    v.chooseDiagnosis('cond.diabetes2_new');
    v.toggleTreatment('tx.lifestyle');
    if (extra) v.toggleTreatment('tx.metformin');
    v.finish();
    return v.view().decision!;
  };
  const a = play(['ask_onset', 'ask_abdomen', 'ask_complaints', 'ask_chest_pain', 'general_exam', 'ask_general',
    'glucometer', 'ft4', 'tsh', 'cbc', 'wait', 'wait', 'wait', 'vitals', 'ecg', 'wait', 'ask_back'], false);
  const b = play(['hba1c', 'ask_general', 'wait'], true);
  expect(a.overall).toBe('A');
  expect(b.overall).toBe('A');
  expect(a.referenceSolved).toBe(true);
  expect(b.referenceSolved).toBe(true);
  expect([a, b].map(d => Math.floor(100 * d.confidence))).toEqual([43, 74]);
  expect([a, b].map(d => d.grades.find(g => g.key === 'defensibility')?.grade)).toEqual(['C', 'B']);
  expect(a.referencePath).toEqual(b.referencePath);
  const path = b.referencePath!;
  expect(path.exams.length).toBeGreaterThan(1);
  expect(b.rational).toContain(path.exams.join(', '));
  expect(b.rational).toContain(path.diagnosis);
  // Пример действий берётся из прежней стратегии сотрудников, без фильтра личной беседы.
  expect(b.reference.minutes).toBe(184);
  expect(b.reference.money).toBe(1000);
  const mark = b.grades.find(g => g.key === 'defensibility')!;
  expect(gradeDetails(b, mark)).not.toContain(T.spikes.patient.notCertain);
  expect(gradeDetails({ ...b, referenceSolved: false }, mark)).toContain(T.spikes.patient.notCertain);
}, 30000);

test('один процентный пункт и новая буква — разные добровольные цели, проверка на границе', () => {
  const first = { ...before, confidence: 44, minutes: 187, money: 2150 };
  const second = { ...before, confidence: 45, minutes: 101, money: 650 };
  expect(costChange(first, second)).toMatch(/86\sмин быстрее.*1\s500/);
  expect(costChange(first, first)).toBe('');
  expect(checkAim('support', first, second)).toBe('met');
  expect(checkAim('grade', first, second)).toBe('missed');
  expect(canChooseAim(first, 'grade')).toBe(true);
  expect(canChooseAim({ ...second, support: 'A' }, 'grade')).toBe(false);
  expect(canChooseAim({ ...second, verdict: 'partly' }, 'grade')).toBe(false);
  for (const [old, grade, minimum] of [['D', 'C', 25], ['C', 'B', 50], ['B', 'A', 75]] as const) {
    const prior = { ...first, confidence: minimum - 1, support: old };
    const improved = { ...second, confidence: minimum, support: grade };
    expect(nextGrade(prior)?.grade).toBe(grade);
    expect(nextGrade(prior)?.minimum).toBe(minimum);
    expect(targetOf('grade', prior)).toContain(grade);
    expect(pastTarget('grade', prior)).toContain(minimum + '\u00a0%');
    expect(checkAim('grade', prior, prior)).toBe('missed');
    expect(checkAim('grade', prior, improved)).toBe('met');
    expect(checkAim('grade', prior, { ...improved, safety: 'D' })).toBe('quality');
    expect(checkAim('grade', prior, { ...improved, verdict: 'wrong' })).toBe('diagnosis');
    expect(checkAim('grade', prior, { ...improved, treatment: 'B' })).toBe('quality');
  }
  expect(checkAim('grade', first, { ...second, confidence: 80, support: 'A' })).toBe('met');
});

test('изменение назначений, их перестановка, отсутствие и другая тактика', () => {
  const item = (name: string) => ({ name, role: 'a' });
  const prior = { setting: 'x', plan: ['a', 'b'], outcome: 'y' };
  const same = { moved: false, added: [], removed: [] };
  expect(careChange(prior, { plan: ['b', 'a'].map(item), settingName: 'x' })).toEqual(same);
  expect(careChange({ ...prior, plan: [] }, { plan: [], settingName: 'x' })).toEqual(same);
  expect(careChange(prior, { plan: ['a', 'c'].map(item), settingName: 'z' }))
    .toEqual({ moved: true, removed: ['b'], added: ['c'] });
});

test('день 24 декабря. Ещё один вопрос позволяет выполнить цель без лишней пробы', () => {
  const old = { ...before, confidence: 8, support: 'D' as const, minutes: 51, money: 150 };
  const finish = (start: boolean) => {
    const visit = createVisit(3705885060, { season: 'winter', draw: 'exam' });
    if (start) visit.act('exam.ask_onset');
    visit.act('exam.ask_general');
    visit.chooseDiagnosis('cond.diabetes2_new');
    visit.toggleTreatment('tx.lifestyle');
    visit.toggleTreatment('tx.metformin');
    visit.finish();
    return attemptOf(visit.view())!;
  };
  const single = finish(false);
  const pair = finish(true);
  expect(single).toMatchObject({ minutes: 2, money: 0, confidence: 23, support: 'D' });
  expect(pair).toMatchObject({ minutes: 4, money: 0, confidence: 26, support: 'C' });
  for (const aim of ['time', 'money'] as const) {
    expect(checkAim(aim, old, single)).toBe('evidence');
    expect(checkAim(aim, old, pair)).toBe('met');
  }
}, 30000);

test('повтор 8.3. За счёт догадки выиграны минуты и рубли, но цель не достигнута', () => {
  const a: AttemptSummary = { ...before, confidence: 41, minutes: 89 };
  const b: AttemptSummary = { ...a, support: 'D', confidence: 8, money: 150, minutes: 51 };
  for (const aim of ['time', 'money'] as const) {
    expect(checkAim(aim, a, b)).toBe('evidence');
    expect(checkAim(aim, b, { ...b, minutes: 50, money: 100 })).toBe('evidence');
    expect(checkAim(aim, a, { ...b, verdict: 'wrong' })).toBe('diagnosis');
    expect(checkAim(aim, a, { ...b, safety: 'B' })).toBe('quality');
    expect(checkAim(aim, a, { ...b, treatment: 'B' })).toBe('quality');
    expect(checkAim(aim, b, b)).toBe('missed');
    const threshold = 'Доводы не ниже C (от 25\u00a0%).';
    expect(targetOf(aim, a)).toContain(threshold);
    expect(targetOf(aim, a, { minutesSpent: 0, money: 0 })).toContain(threshold);
    expect(pastTarget(aim, a)).toContain(threshold);
    expect(targetOf(aim, b)).toContain(threshold);
  }
  expect(checkAim('support', b, { ...b, confidence: 9 })).toBe('met');
  expect(checkAim('diagnosis', { ...b, verdict: 'wrong' }, b)).toBe('met');
});

test('экономия. Достигнутый уровень доводов сохраняем, при D требуется C, граница включена', () => {
  for (const [support, grade, minimum, weaker] of [
    ['A', 'A', 75, 'B'], ['B', 'B', 50, 'C'], ['C', 'C', 25, 'D'], ['D', 'C', 25, 'D'],
  ] as const) {
    const old = { ...before, support, confidence: support === 'D' ? 8 : minimum + 9 };
    const saved = { ...old, support: grade, confidence: minimum, minutes: old.minutes - 1, money: old.money - 1 };
    for (const aim of ['time', 'money'] as const) {
      expect(targetOf(aim, old)).toContain(grade + ' (от ' + minimum + '\u00a0%)');
      expect(pastTarget(aim, old)).toContain(grade + ' (от ' + minimum + '\u00a0%)');
      expect(checkAim(aim, old, saved)).toBe('met');
      expect(checkAim(aim, old, { ...saved, confidence: minimum - 1, support: weaker })).toBe('evidence');
    }
    expect(checkAim('time', old, { ...saved, minutes: old.minutes })).toBe('missed');
    expect(checkAim('money', old, { ...saved, money: old.money })).toBe('missed');
  }
});
