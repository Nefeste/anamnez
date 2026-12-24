// bun tools/e2e/same-day.ts. Одинаковые игровые действия до и после смены порядка.
// Сверяем данные, которые видит игрок. Изменения часов и порядка строк ожидаемы.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { db } from '../../src/content';
import { DAILY_PICK, dailyCaseSeed, dailyDays, seasonOfDay } from '../../src/state/daily';
import { createVisit } from '../../src/state/visit';

assert.equal(db.contentVersion, 88);
assert.equal(DAILY_PICK, 2);
const questions = ['ask_onset', 'ask_complaints', 'ask_general', 'ask_back', 'ask_abdomen', 'ask_urinary'];
const exams = ['hba1c', 'glucose_lab', 'glucometer', 'us_abdomen'];
const sequences = [[...questions, ...exams], [...exams, ...questions], [...questions, ...exams].reverse()];
const digest = (object: unknown) => createHash('sha256').update(JSON.stringify(object)).digest('hex');
const run = (day: string, order: string[], draw: 'exam' | 'order') => {
  const visit = createVisit(dailyCaseSeed(day), { season: seasonOfDay(day), draw });
  for (const name of order) visit.act('exam.' + name);
  while (visit.view().pending.length) visit.waitForResults();
  const v = visit.view();
  assert.equal(v.decision, undefined);
  assert.equal(v.reviewHypothesis, undefined);
  assert.equal(v.correctHypothesis, undefined);
  const values = [...v.groups].sort((a, b) => a.exam.localeCompare(b.exam)).map(g => ({
    exam: g.exam, lines: g.lines, unclear: g.unclear,
    conflict: g.conflict?.slice().sort((a, b) => a.f.localeCompare(b.f)),
    paired: g.paired?.map(p => ({ general: p.general, details: [...p.details].sort((a, b) => a.f.localeCompare(b.f)) })),
    image: g.image, marks: g.marks,
  }));
  return { identity: digest([v.title, v.complaints]), count: values.length,
    data: digest(values), money: v.money, clock: v.clock, minutes: v.minutesSpent };
};
const samples = dailyDays(new Date(2026, 11, 24)).map(day => {
  const old = sequences.slice(0, 2).map(order => run(day, order, 'order'));
  const current = sequences.map(order => run(day, order, 'exam'));
  const first = current[0];
  for (const x of [...old, ...current]) {
    assert.equal(x.identity, first.identity);
    assert.equal(x.count, first.count);
    assert.equal(x.money, first.money);
  }
  assert(first.count > 0);
  for (const x of current) assert.equal(x.data, first.data, day);
  return { day, seed: dailyCaseSeed(day), count: first.count, identity: first.identity,
    before: old.map(x => x.data), current: current.map(x => x.data), clock: current.map(x => x.clock), money: first.money };
});
const oldChanged = samples.filter(s => s.before[0] !== s.before[1]).length;
const stable = samples.filter(s => new Set(s.current).size === 1).length;
const timings = samples.filter(s => new Set(s.clock).size > 1).length;
console.log(JSON.stringify({ dates: samples.length, oldChanged, stable, timings, sequences, samples }, null, 2));
