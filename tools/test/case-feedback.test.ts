import { expect, test } from 'bun:test';
import { homeEffect } from '../../src/state/caseView';
import { highlighted, replyEvidence } from '../../src/state/leads';
import { createVisit } from '../../src/state/visit';
import { replyOf, sectionsOf } from '../../src/ui/case/reply';

// Два прохода игрока 23.12 на базе 88. Одно зерно, без доступа теста к скрытой карте.
const winter = () => createVisit(2845749426);

test('рост без прямой улики, возражение против ушедшей версии и те же фразы в разговоре', () => {
  const a = winter();
  a.act('exam.ask_onset');
  const onset = a.view().groups[0].lines;
  const opening = replyOf(onset, false);
  expect(opening.said.some(l => l.f === 'hx.onset_hours')).toBe(true);
  expect(opening.said.filter(l => l.f.includes('cough'))).toHaveLength(0);
  expect(sectionsOf(onset, []).cough).toHaveLength(3);
  const then = a.view().hints;
  a.act('exam.ask_abdomen');
  const v = a.view();
  const g = v.groups[0];
  const ev = replyEvidence(v, then, g);
  const raised = ev.find(x => x.h.id === 'cond.arvi')!;
  expect(raised.up).toBe(true);
  expect(raised.pro).toBeUndefined();
  const rival = ev.find(x => x.h.id === 'cond.gastroenteritis')!;
  expect(rival.down).toBe(true);
  expect(rival.against.map(l => l.f)).toContain('sym.diarrhea');
  expect(rival.pro?.f).toBe('sym.anorexia');
  const ids = highlighted(ev).map(l => l.f);
  const short = replyOf(g.lines, false, ids);
  expect(short.said.map(x => x.f)).toEqual(expect.arrayContaining(['sym.fatty_food', 'sym.dagger_pain', 'sym.diarrhea']));
  expect(short.said.length + short.more).toBe(g.lines.length);
  const all = sectionsOf(g.lines, ids);
  expect(Object.values(all).flat().length).toBe(g.lines.length);
  expect(new Set(Object.values(all).flat())).toEqual(new Set(g.lines));
  for (const l of all.comparison) expect(g.lines).toContain(l);
  for (const x of ev) {
    if (x.pro) expect(g.lines).toContain(x.pro);
    for (const n of x.against) expect(g.lines).toContain(n);
  }
  expect(replyEvidence({ ...v, hints: [] }, then, g)).toEqual([]);
  expect(replyEvidence({ ...v, interviewContext: undefined }, then, g)).toEqual([]);
  expect(replyEvidence(v, then, { ...g, fresh: false })).toEqual([]);
  expect(replyEvidence(v, then, { ...g, card: true })).toEqual([]);
  a.act('exam.ask_complaints');
  const next = a.view();
  const changed = replyEvidence(next, v.hints, next.groups[0]);
  expect(changed.find(x => x.h.id === 'cond.arvi')?.against.map(l => l.f)).toContain('sym.rhinorrhea');
});

test('та же неделя и разные причины. В одном плане нет лечения причины, в другом оно не подействовало', () => {
  const outcome = (dx: string, tx: string) => {
    const a = winter();
    a.act('exam.ask_onset');
    a.act('exam.ask_abdomen');
    a.chooseDiagnosis(dx);
    a.toggleTreatment(tx);
    a.finish();
    return a.view().decision!;
  };
  const x = outcome('cond.arvi', 'tx.rest_fluids');
  const y = outcome('cond.dyspepsia_functional', 'tx.ppi');
  expect(x.outcome).toBe(y.outcome);
  expect(x.grades.find(g => g.key === 'treatment')?.grade).toBe('D');
  expect(y.grades.find(g => g.key === 'treatment')?.grade).toBe('A');
  expect(x.courseNote).toContain('не было лечения причины');
  expect(y.courseNote).toContain('могло помочь');
  expect(homeEffect({ kind: 'reaction', cured: false }, true, 'C')).toBeUndefined();
  expect(homeEffect({ kind: 'recovered', cured: true }, true, 'A')).toContain('подействовало');
  expect(homeEffect({ kind: 'improved', cured: false }, false, 'B')).toContain('само по себе');
}, 30000);
