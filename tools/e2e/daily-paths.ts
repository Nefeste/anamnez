// bun tools/e2e/daily-paths.ts. Контроль двух разных вопросов в каждой доступной дате базы 88.
// Это проверка игрового пути, а не оценка критика. Выбор делаем по открытой карте.
import assert from 'node:assert/strict';
import { db } from '../../src/content';
import { dailyCaseSeed, dailyDays, seasonOfDay } from '../../src/state/daily';
import { createVisit } from '../../src/state/visit';
import { openQuestions } from '../../src/state/leads';
import { answerDifferences, remainingChecks, visitChanges } from '../../src/ui/case/changes';

const draw = process.argv.includes('--legacy') ? 'order' : 'exam';
const day = new Date(2026, 11, 24);
assert.equal(db.contentVersion, 88);

const reports = dailyDays(day).map(date => {
  const seed = dailyCaseSeed(date);
  const begin = () => {
    const v = createVisit(seed, { season: seasonOfDay(date), draw });
    v.act('exam.ask_onset');
    return v;
  };
  const start = begin().view();
  const options = openQuestions(start);
  const chosen = start.hints[0]?.id;
  assert.equal(new Set(options.map(q => q.exam)).size, options.length);
  const routes = options.map(q => {
    assert(chosen);
    const v = begin();
    assert.equal(v.view().title, start.title);
    assert.deepEqual(v.view().hints, start.hints);
    v.act(q.exam);
    const before = v.view();
    assert.equal(before.minutesSpent - start.minutesSpent, q.minutes);
    assert.equal(before.money, start.money);
    assert.equal(before.reviewHypothesis, undefined);
    assert.deepEqual(answerDifferences(before), []);
    assert.deepEqual(remainingChecks(before), []);
    const order = before.hints.map(h => h.id);
    v.chooseDiagnosis(chosen);
    v.finish();
    const after = v.view();
    const steps = visitChanges(after);
    assert.equal(steps.length, 3);
    assert.equal(steps[2].exam, q.exam);
    assert.equal(after.reviewHypothesis?.id, chosen);
    assert.equal(steps[2].after, Math.floor(after.decision!.confidence * 100));
    for (const entry of answerDifferences(after)) {
      assert(before.groups.some(group => group.key === entry.key &&
        group.lines.some(l => l.text === entry.text && l.f === entry.f && l.shown === entry.shown)));
    }
    for (const proposed of remainingChecks(after)) {
      assert(!before.done.includes(proposed) && !before.unavailable[proposed]);
    }
    return { exam: q.exam, time: q.minutes, order, before: steps[2].before, after: steps[2].after,
      differences: answerDifferences(after).length, next: remainingChecks(after) };
  });
  if (routes.length === 2) assert.equal(routes[0].before, routes[1].before);
  return { date, seed, chosen, routes };
});
const paired = reports.filter(r => r.routes.length === 2);
const count = (pick: (route: typeof reports[number]['routes'][number]) => unknown) =>
  paired.filter(r => JSON.stringify(pick(r.routes[0])) !== JSON.stringify(pick(r.routes[1]))).length;
console.log(JSON.stringify({ base: db.contentVersion, draw, dates: reports.length, paired: paired.length,
  distinctQuestions: new Set(reports.flatMap(r => r.routes.map(q => q.exam))).size,
  differentLeaders: count(q => q.order[0]), differentOrder: count(q => q.order),
  differentConfidence: count(q => q.after), differentMinutes: count(q => q.time), reports }, null, 2));
