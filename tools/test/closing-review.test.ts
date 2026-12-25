// Только разбор уже законченного приёма. Состояние пациента не выдаётся экрану до решения.
import { expect, test } from 'bun:test';
import { T } from '../../src/i18n';
import { createVisit } from '../../src/state/visit';
import { answerDifferences, remainingChecks, visitChanges, changesFor } from '../../src/ui/case/changes';

const seed = 3705885060;
const dx = 'cond.diabetes2_new';

test('версия игрока и верная версия, частный ответ и его происхождение на одном шаге', () => {
  const v = createVisit(seed, { season: 'winter' });
  v.act('exam.ask_onset');
  v.act('exam.ask_abdomen');
  v.act('exam.abdomen_palpation');
  v.chooseDiagnosis('cond.gastroenteritis');
  const open = v.view();
  expect(open.reviewHypothesis).toBeUndefined();
  expect(answerDifferences(open)).toEqual([]);
  v.finish();
  const closed = v.view();
  expect(closed.decision?.truth).toBe(dx);
  expect(closed.reviewHypothesis?.id).toBe('cond.gastroenteritis');
  expect(closed.draft.hypotheses).toEqual(open.draft.hypotheses);
  const notes = answerDifferences(closed);
  for (const f of ['sym.vomiting', 'sym.bloating', 'sym.bloody_diarrhea']) {
    const item = notes.find(o => o.f === f);
    expect(item?.exam).toBe('exam.ask_abdomen');
    expect(item?.shown).toBe(true);
    expect(item?.text).toBe(open.results.find(l => l.f === f)?.text);
  }
  // Оспариваем только то, что реально показано. Срок кашля и широкое «нет» уже исключены.
  expect(notes.some(o => o.f.includes('cough') || o.f === 'sym.diarrhea')).toBe(false);
  expect(closed.decision?.causes.some(c => c.cause.includes('ложной'))).toBe(false);
  const path = visitChanges(closed);
  expect(path[2].exam).toBe('exam.ask_abdomen');
  // До восстановления второй части ответа доли были 19 → 20 и 5 → 4.
  expect([path[2].before, path[2].after, path[2].truthBefore, path[2].truthPct]).toEqual([19, 2, 5, 5]);
  expect(path[2].details.slice(0, path[2].summaryCount).some(l => l.f === 'sym.bloody_diarrhea')).toBe(true);
  expect(path[2].incorrect.length).toBe(3);
  expect(path[3].incorrect.length).toBe(0);
}, 30000);

test('глюкометр, результат лаборатории и гликированный гемоглобин не заменяют друг друга в разборе', () => {
  const v = createVisit(seed, { season: 'winter' });
  for (const name of ['glucose_lab', 'ask_general', 'ask_urinary', 'glucometer']) v.act('exam.' + name);
  v.waitForResults();
  v.act('exam.hba1c');
  v.waitForResults();
  v.chooseDiagnosis(dx);
  // Разбор доступен и когда игрок не добавлял свой диагноз в ряд.
  expect(v.view().reviewHypothesis).toBeUndefined();
  v.finish();
  const c = v.view();
  const h = c.reviewHypothesis!;
  expect(c.differential.find(o => o.id === dx)).toBeUndefined();
  expect(h.id).toBe(dx);
  expect(c.money).toBe(700);
  expect(c.minutesSpent).toBe(140);
  expect(visitChanges(c).map(q => q.after)).toEqual([5, 16, 16, 3, 1, 9]);
  expect(h.pro.some(x => x.f === 'lab.hba1c_high')).toBe(true);
  expect(h.con.filter(x => x.f === 'lab.glucose_high')).toHaveLength(1);
  expect(h.con.some(x => x.f === 'sym.thirst')).toBe(true);
  expect(changesFor(c).map(q => q.exam)).toEqual(['exam.glucometer', 'exam.glucose_lab', 'exam.hba1c']);
  expect(changesFor(c).map(q => [q.before, q.after])).toEqual([[16, 3], [3, 1], [1, 9]]);
  expect(changesFor(c).map(q => q.result.replace(/\s+/g, ' '))).toEqual(['Глюкоза 5,5 ммоль/л', 'Глюкоза 5,5 ммоль/л', 'Гликированный гемоглобин 11,1 %']);
  expect(h.confirm[0]).toMatchObject({ exam: 'exam.hba1c', done: true, state: 'present' });
  expect(remainingChecks(c)).toContain('exam.urine_dipstick');
  expect(remainingChecks({ ...c, reviewHypothesis: { ...h, unchecked: [] } })).toEqual([]);
  expect(remainingChecks({ ...c, reviewHypothesis: undefined })).toEqual([]);
  const badKey = { ...c, groups: [...c.groups].reverse() };
  expect(changesFor(badKey).every(x => x.exam === 'exam.glucometer')).toBe(true);
  expect(answerDifferences({ ...c, decision: undefined })).toEqual([]);
}, 30000);

test('истинный ноль, доля меньше процента и результат на пороге различимы', () => {
  expect(T.review.share(0, 0, true, false)).toBe('<1 → 0\u00a0%');
  expect(T.review.share(0, 1, false)).toBe('0 → 1\u00a0%');
  expect(T.review.share(undefined, 0, false, true)).toBe('<1\u00a0%');
  expect(T.daily.evidence('D', 0, true)).toContain('<1\u00a0%');
  expect(T.spikes.patient.support(0, 0, true)).toContain('<1\u00a0%');
  expect(T.review.prescription(0)).toBe('Без назначений');
  expect(T.review.prescription(2)).toBe('2\u00a0назначения');
});
