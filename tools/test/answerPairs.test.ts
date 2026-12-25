import { test, expect } from 'bun:test';
import { BROAD_DENIALS, interviewFacts } from '../../src/state/answerScope';
import { T } from '../../src/i18n';
import { db } from '../../src/content';
import { evidenceFor } from '../../src/engine/med/differential';
import { contextOf, posterior } from '../../src/engine/med/infer';
import type { Observation } from '../../src/engine/med/types';
import { candidates, replyContext } from '../../src/state/caseView';
import { createVisit } from '../../src/state/visit';
import { replyOf } from '../../src/ui/case/reply';

const seed = 3705885060;
test('24 декабря, два вопроса. Наличие жидкого стула не опровергается общим отрицанием', () => {
  const v = createVisit(seed, { season: 'winter' });
  v.act('exam.ask_onset');
  v.act('exam.ask_abdomen');
  v.toggleHypothesis('cond.gastroenteritis');
  const view = v.view();
  const answer = view.groups[0];
  for (const lines of [view.results, answer.lines, replyOf(answer.lines, true).said, replyOf(answer.lines, false).said]) {
    expect(lines.some(o => o.f === 'sym.bloody_diarrhea' && o.shown)).toBe(true);
    expect(lines.some(o => o.f === 'sym.diarrhea' && !o.shown)).toBe(false);
    expect(lines.some(o => /Стул обычный|Стула с кровью нет/.test(o.text))).toBe(false);
  }
  expect(answer.unclear).toContain('учитываются оба ответа');
  const contrary = view.differential[0].con.find(c => c.f === 'sym.diarrhea');
  expect(contrary?.state).toBe('unknown');
  expect(contrary?.text).toContain('В уточнении ответ другой');
  expect(contrary?.text).not.toContain('Стул обычный');
});

test('на повторе отрицание частых позывов малыми порциями не отрицает другое количество мочи', () => {
  for (const names of [['urinary', 'general'], ['general', 'urinary']]) {
    const v = createVisit(seed, { season: 'winter' });
    for (const e of ['hba1c', 'glucose_lab', ...names.map(x => 'ask_' + x)]) v.act('exam.' + e);
    const lines = v.view().results;
    expect(lines.some(l => /Мочеиспускание не учащено|Мочится как обычно/.test(l.text))).toBe(false);
    const frequency = lines.find(l => l.f === 'sym.frequency');
    if (frequency && !frequency.shown) expect(frequency.text).toContain('малыми порциями');
  }
});

// Пары в обе стороны. Никакая жалоба и отдельный результат осмотра не должны потеряться.
test('в любом порядке общее отрицание становится оговоркой, в расчёте сохраняются оба измерения', () => {
  const patient = { sex: 'm' as const, age: 35, season: 'winter' as const, complaints: ['sym.fatigue'] };
  const all = candidates();
  for (const [detail, general] of BROAD_DENIALS) {
    const exam = (f: string) => Object.keys(db.exams).find(id => db.exams[id].kind === 'ask'
      && db.exams[id].checks.some(c => c.f === f))!;
    const yes: Observation = { exam: exam(detail), f: detail, shown: true };
    const no: Observation = { exam: exam(general), f: general, shown: false };
    expect(yes.exam).toBeDefined();
    expect(no.exam).toBeDefined();
    const extra = { f: 'lab.hba1c_high', exam: 'exam.hba1c', shown: true, value: 11.1 };
    for (const observation of [yes, { ...yes, exam: 'complaint' }]) {
      const neutral = [observation, extra];
      const sameMeasurements = [observation, no, extra];
      const reference = posterior(db, all, sameMeasurements, contextOf(db, patient, sameMeasurements));
      for (const raw of [[no, observation, extra], [observation, no, extra]]) {
        const filter = replyContext(raw);
        expect(raw.filter(filter.visible)).toEqual(neutral);
        const fresh = contextOf(db, patient, raw);
        expect(filter.caution([no])).toContain(db.findings[general].name.ru.slice(1));
        expect(filter.caution([observation])).toEqual(filter.caution([no]));
        expect(filter.caution([extra])).toBeUndefined();
        const present = posterior(db, all, raw, fresh);
        expect(interviewFacts(raw)).toEqual(raw);
        expect(present).toEqual(posterior(db, all, interviewFacts(raw), fresh));
        const comparison = new Map(reference.map(b => [b.id, b.p]));
        for (const v of present) expect(v.p).toBeCloseTo(comparison.get(v.id)!, 13);
        const h = evidenceFor(db, 'cond.gastroenteritis', raw, fresh, patient, [yes.exam, no.exam]);
        expect(h).toEqual(evidenceFor(db, 'cond.gastroenteritis', sameMeasurements, fresh, patient, [yes.exam, no.exam]));
      }
    }
    const consistent = [yes, { ...no, shown: true }];
    expect(consistent.filter(replyContext(consistent).visible)).toEqual(consistent);
    const alone = [{ ...yes, shown: false }, no];
    expect(replyContext(alone).visible(no)).toBe(true);
  }
}, 90000);

test('отрицание относится только к тому, что проверялось, и не подменяет другие уточнения', () => {
  const row: Observation = { f: 'sym.flank_pain', shown: true, exam: 'exam.ask_back' };
  const no = { f: 'sym.back_pain', shown: false, exam: 'exam.ask_back' };
  expect(replyContext([row, no]).visible(no)).toBe(false);
  expect(replyContext([no]).visible(no)).toBe(true);
  for (const f of Object.keys(T.spikes.talk.specificNo)) {
    expect(db.findings[f].texts.absent?.length).toBeGreaterThan(0);
    const r = replyContext([{ f, shown: false }]);
    expect(r.text({ f, shown: false }, 'X')).toBe(T.spikes.talk.specificNo[f]);
    expect(r.text({ f, shown: true }, 'Y')).toBe('Y');
  }
});