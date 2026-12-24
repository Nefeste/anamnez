import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { interviewFacts, uncertainAnswers } from '../../src/state/answerScope';
import { evidenceFor } from '../../src/engine/med/differential';
import { contextOf, posterior } from '../../src/engine/med/infer';
import type { Observation } from '../../src/engine/med/types';
import { candidates, replyContext } from '../../src/state/caseView';
import { dailyCaseSeed } from '../../src/state/daily';
import { createVisit } from '../../src/state/visit';
import { T } from '../../src/i18n';

const ids = ['sym.cough', 'sym.cough_long', 'sym.cough_3w', 'sym.chronic_cough'];
const patient = { sex: 'm', age: 35, season: 'winter', complaints: ['sym.fatigue'] } as const;
const answer = (f: string, shown: boolean): Observation => ({
  f, shown, exam: f === 'sym.cough' ? 'exam.ask_complaints' : 'exam.ask_onset',
});

test('день 24 декабря. Независимо от порядка вопросов нет противоречащих сроков или довода из спорных слов', () => {
  // Новый вывод не должен подменить пациента в уже начатой игре.
  expect(dailyCaseSeed('2026-12-16', 88)).toBe(2531868316);
  const seed = dailyCaseSeed('2026-12-24', 88);
  expect(seed).toBe(3705885060);
  for (const order of [['onset', 'complaints'], ['complaints', 'onset']]) {
    const v = createVisit(seed, { season: 'winter' });
    for (const id of order) v.act('exam.ask_' + id);
    v.toggleHypothesis('cond.diabetes2_new');
    const state = v.view();
    expect(state.minutesSpent).toBe(5);
    expect(state.money).toBe(0);
    expect(state.groups.length).toBe(2);
    const all = [...state.results, ...state.groups.flatMap(g => g.lines)];
    const disputed = ['sym.cough', 'sym.cough_3w', 'sym.cough_long'];
    if (order[0] === 'onset') {
      expect(state.groups.every(g => !!g.unclear)).toBe(true);
      expect(all.filter(l => disputed.includes(l.f))).toEqual([]);
      expect(state.differential[0].con.some(c => disputed.includes(c.f))).toBe(false);
    }
    expect(all.some(l => l.text.includes('всего несколько дней'))).toBe(false);
    expect(all.some(l => l.f === ids[0] && !l.shown) && all.some(l => ids.includes(l.f) && l.shown)).toBe(false);
    v.act('exam.ask_onset');
    expect(v.view().minutesSpent).toBe(5);
  }
}, 30000);

test('все сочетания сроков. Расхождение симметрично, без влияния на подсказки, расчёт и доску', () => {
  const ctx = { ...patient, complaints: [...patient.complaints] };
  const cands = candidates();
  for (let bits = 0; bits < 16; bits++) {
    const raw = ids.map((f, i) => answer(f, !!(bits & (1 << i))));
    const both = new Set(raw.filter((o, i) => raw.some((p, j) => o.shown !== p.shown && (o.shown ? i > j : i < j))).map(o => o.f));
    const unsure = uncertainAnswers(raw);
    expect([...(unsure ?? [])]).toEqual([...both]);
    expect(uncertainAnswers([...raw].reverse())).toEqual(unsure);
    const visible = replyContext(raw);
    const facts = raw.filter(o => !both.has(o.f));
    expect(raw.filter(visible.visible)).toEqual(facts);
    const available = interviewFacts(raw);
    expect(available).toEqual(facts);
    const a = contextOf(db, ctx, available);
    const b = contextOf(db, ctx, facts);
    expect(posterior(db, cands, available, a)).toEqual(posterior(db, cands, facts, b));
    for (const id of ['cond.diabetes2_new', 'cond.pulmonary_tb', 'cond.acute_bronchitis']) {
      const seen = evidenceFor(db, id, available, a, ctx, ['exam.ask_onset', 'exam.ask_complaints']);
      expect([...seen.pro, ...seen.con].every(f => !both.has(f.f))).toBe(true);
    }
  }
});

test('одиночный ответ не сообщает о кашле, если известна только отрицание долгого кашля', () => {
  const negatives = [answer(ids[1], false), answer(ids[2], false)];
  const view = replyContext(negatives);
  expect(view.text(negatives[0], 'X')).toBe(T.spikes.talk.noWeek);
  expect(view.text(negatives[1], 'X')).toBe(T.spikes.talk.noThreeWeeks);
  const yes = ids.map(f => answer(f, true));
  const consistent = replyContext(yes);
  expect(consistent.text(yes[1], 'X')).toBe(db.findings[ids[1]].name.ru);
  expect(consistent.text(yes[2], 'X')).toBe(db.findings[ids[2]].name.ru);
  expect(consistent.text(yes[0], 'Y')).toBe('Y');
  expect(uncertainAnswers([])).toBeUndefined();
  expect(uncertainAnswers([answer('lab.hba1c_high', true), ...negatives])).toBeUndefined();
});
