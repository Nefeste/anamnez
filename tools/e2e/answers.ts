// Анализ только игровых ответов при фиксированных действиях, без чтения правды о пациентах.
import { db } from '../../src/content';
import { Rng } from '../../src/engine/core/rng';
import { complaintObservations, runExam, examFits } from '../../src/engine/med/exams';
import { generatePatient } from '../../src/engine/med/generate';
import type { Observation } from '../../src/engine/med/types';
import { DEPARTMENT, replyContext } from '../../src/state/caseView';
import { dailyCaseSeed, dailyDays, seasonOfDay } from '../../src/state/daily';
import { BROAD_DENIALS } from '../../src/engine/med/answers';

const keys = Object.keys(db.exams).filter(k => db.exams[k].kind === 'ask').sort();
const daily = dailyDays(new Date(2026, 11, 24)).map(day => ({ day, seed: dailyCaseSeed(day, 88), season: seasonOfDay(day) }));
const others = Array.from({length: 500}, (_, k) => ({ seed: 12000 + k, season: 'winter' as const }));
for (const [label, samples] of [['calendar', daily], ['clinic', others]] as const) {
  let patients = 0, asked = 0, unaltered = 0, missed = 0;
  const before: Record<string, number> = {};
  const after: Record<string, number> = {};
  for (const { seed, season } of samples) {
    const p = generatePatient(db, seed, { department: DEPARTMENT, season });
    const rng = Rng.seeded(seed).fork('visit');
    const own = complaintObservations(p);
    const questions = keys.filter(k => examFits(db.exams[k], p));
    const raw: Observation[] = [...own, ...questions.flatMap((k, i) => runExam(db, p, k, rng.fork(`order:${i+1}:${k}`)))];
    const context = replyContext(raw);
    const shown = raw.filter(x => x.exam === 'complaint' || context.visible(x));
    for (const [items, out] of [[raw, before],[shown,after]] as const) {
      const no = new Set(items.filter(o => !o.shown).map(o => o.f));
      const yes = new Set(items.filter(o => o.shown).map(o => o.f));
      for (const [detail, general] of BROAD_DENIALS) {
        if (yes.has(detail) && no.has(general)) {
          const pair = detail + ' / ' + general;
          out[pair] = (out[pair] ?? 0) + 1;
        }
      }
    }
    const yes = new Set(shown.filter(o => o.shown).map(o => o.f));
    if (own.every(o => yes.has(o.f))) unaltered++;
    for (const rawPositive of raw.filter(o => o.shown && !context.uncertain?.has(o.f))) {
      if (!shown.includes(rawPositive)) missed++;
    }
    asked += questions.length;
    patients++;
  }
  console.log(JSON.stringify({ label, patients, base: db.contentVersion, measures: BROAD_DENIALS.length, asked, unaltered, missed, before, after }));
  if (missed || Object.keys(after).length || unaltered !== patients) process.exitCode=1;
}
