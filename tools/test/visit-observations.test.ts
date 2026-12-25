import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { Rng } from '../../src/engine/core/rng';
import { complaintObservations, runExam } from '../../src/engine/med/exams';
import { generatePatient } from '../../src/engine/med/generate';
import { contextOf, posterior } from '../../src/engine/med/infer';
import { interviewFacts } from '../../src/state/answerScope';
import { type CaseInput, candidates, DEPARTMENT, makeCaseView } from '../../src/state/caseView';
import { createVisit } from '../../src/state/visit';

test('личный приём и смена. Оговорка игрока не меняет расчёт дежурного или историю ранних ответов', () => {
  const seed = 3705885060;
  const patient = generatePatient(db, seed, { department: DEPARTMENT, season: 'winter' });
  const done = ['exam.ask_onset', 'exam.ask_complaints'];
  const rng = Rng.seeded(seed).fork('visit');
  const arrived = done.map((exam, i) => ({
    step: i + 1, exam, at: i ? 485 : 482,
    obs: runExam(db, patient, exam, rng.fork(`order:${i + 1}:${exam}`)),
  }));
  const entry: CaseInput = {
    patient, version: 1, clock: 485, minutesSpent: 5, money: 0, step: 2,
    done, arrived, pending: [], meanwhile: [], draft: { treatments: [], setting: 'home' },
  };
  const initial = complaintObservations(patient);
  const raw = [...initial, ...arrived.flatMap(a => a.obs)];
  const filtered = interviewFacts(raw);
  expect(filtered.length).toBeLessThan(raw.length);
  const list = candidates();
  const compare = (obs: typeof filtered) => posterior(db, list, obs, contextOf(db, patient, obs));
  const unit = makeCaseView(entry);
  const one = makeCaseView({ ...entry, single: true });
  expect(unit.groups.every(g => g.countedConflict && g.unclear?.includes('смены'))).toBe(true);
  expect(one.groups.every(g => !g.countedConflict && g.unclear?.includes('не учитываются'))).toBe(true);
  for (const [v, expected] of [[unit, compare(raw)], [one, compare(filtered)]] as const) {
    expect(v.hints.map(h => [h.id, h.outOf10])).toEqual(expected.slice(0, v.hints.length).map(b => [b.id, Math.round(b.p * 10)]));
  }
  const chosen = compare(filtered)[0].id;
  const visit = createVisit(seed, { season: 'winter' });
  for (const q of done) visit.act(q);
  expect(visit.view().hints).toEqual(one.hints);
  visit.chooseDiagnosis(chosen);
  visit.finish();
  const result = visit.view().decision!;
  const steps = [initial, [...initial, ...arrived[0].obs], raw];
  const expected = steps.map(obs => compare(interviewFacts(obs)).find(b => b.id === chosen)!.p);
  expect(result.confidence).toBe(expected.at(-1)!);
  expect(result.timeline.map(t => t.chosenPct)).toEqual(expected.map(x => Math.floor(100 * x)));
  expect(makeCaseView(entry).hints).toEqual(unit.hints);
}, 30000);
