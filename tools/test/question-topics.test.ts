import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { T } from '../../src/i18n';
import { createVisit } from '../../src/state/visit';
import type { Line } from '../../src/state/caseView';
import { openQuestions } from '../../src/state/leads';
import { comparisonReply, historyReply, paragraphs, replyOf, subjects } from '../../src/ui/case/reply';

const winter = () => createVisit(3705885060, { season: 'winter', draw: 'exam' });

test('24 декабря. В кратком ответе есть и вес, и жажда, обе части расхождения читаются рядом', () => {
  for (const topics of [['general', 'chest_pain'], ['chest_pain', 'general']]) {
    const visit = winter();
    for (const topic of topics) {
      visit.act('exam.ask_' + topic);
      const { lines } = visit.view().groups[0];
      const required = topic === 'general'
        ? ['sym.thirst', 'sym.weight_loss', 'sym.weight_gain'] : ['hx.angina_low_threshold', 'sym.chest_pain_exertion'];
      for (const selected of [[], ['sym.polyuria', 'sym.high_bp_readings'], ['sym.dizziness', 'sym.thirst']]) {
        const { said, more } = comparisonReply(lines, selected[0]);
        expect(said).toEqual(historyReply(lines).said);
        expect(said.slice(0, required.length).map(l => l.f)).toEqual(required);
        expect(said.length + more).toBe(lines.length);
        expect(said.filter(l => l.shown)).toEqual(expect.arrayContaining(lines.filter(l => l.shown)));
        if (topic === 'chest_pain') {
          expect(said[0].text).toContain('Ответы расходятся');
          expect(said[1].text).toContain('при нагрузке нет');
        }
      }
    }
  }
});

test('при сравнении существенны и тема выбранного вопроса, и ответы на остальные его части', () => {
  const visit = winter();
  for (const topic of ['onset', 'complaints']) visit.act('exam.ask_' + topic);
  const question = openQuestions(visit.view()).find(q => q.exam === 'exam.ask_general')!;
  expect(question.finding).toBe('sym.thirst');
  visit.act(question.exam);
  const g = visit.view().groups[0];
  const first = comparisonReply(g.lines, question.finding);
  const ids = first.said.map(l => l.f);
  expect(ids).toEqual(expect.arrayContaining([question.finding, 'sym.weight_gain', 'sym.weight_loss']));
  expect(ids).not.toContain('sym.syncope');
});

test('у трёх уточнений в вопросе есть три ответа, даже при большом числе других находок', () => {
  const exam = 'exam.ask_complaints';
  const required = ['sym.cough', 'sym.rhinorrhea', 'sym.fever_hx'];
  const lines: Line[] = db.exams[exam].checks.map(({ f }, index) => ({ exam, f, text: f, shown: index > 4 && index < 9 }));
  const { said, more } = replyOf(lines, false);
  expect(said.slice(0, 3).map(l => l.f)).toEqual(required);
  expect(said.filter(l => l.shown)).toHaveLength(4);
  expect(more + said.length).toBe(lines.length);
  const omitted = lines.filter(l => l.f !== 'sym.cough');
  expect(replyOf(omitted, false).said.some(l => l.f === 'sym.cough')).toBe(false);
  expect(comparisonReply([], required[0])).toEqual({ said: [], more: 0, extra: undefined });
});

test('короткая и полная реплики опираются на те же открытые строки во всех вопросах базы', () => {
  expect(Object.keys(subjects).sort()).toEqual(Object.keys(T.spikes.talk.questions).sort());
  for (const exam of Object.keys(T.spikes.talk.questions)) {
    const keys = db.exams[exam].checks.map(c => c.f);
    expect(subjects[exam].every(f => keys.includes(f))).toBe(true);
    const lines = db.exams[exam].checks.map(({ f }) => ({ f, exam, text: f, shown: false }));
    for (const n of [1, 2, 3, 9, 99]) {
      const mixed = lines.map((line, i) => ({ ...line, shown: (i + 1) % n === 0 }));
      const { said, more } = replyOf(mixed, false);
      expect(paragraphs(said).flat()).toEqual(said);
      expect(new Set(said).size).toBe(said.length);
      expect(more + said.length).toBe(mixed.length);
      expect(said.every(l => mixed.includes(l))).toBe(true);
      expect(historyReply(mixed).said).toEqual(said);
      for (const item of mixed) {
        const compared = comparisonReply(mixed, item.f);
        expect(compared.said).toEqual(said);
        expect(compared.extra).toBe(said.includes(item) ? undefined : item);
      }
      expect(mixed.filter(l => l.shown).every(l => said.includes(l))).toBe(true);
      expect(new Set(replyOf(mixed, true).said)).toEqual(new Set(mixed));
    }
  }
});
