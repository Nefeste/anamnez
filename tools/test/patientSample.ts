// В четырёх тестах по 12–60 тысяч пациентов. Делим по исходным индексам, чтобы при любом
// числе процессов сохранились зерно и сезон. Из каждого отрезка возвращаются только нужные данные.
import { availableParallelism } from 'node:os';
import { db } from '../../src/content';
import { generatePatient, type GenContext } from '../../src/engine/med/generate';
import type { Patient } from '../../src/engine/med/types';

type Context = Omit<GenContext, 'season'>;
type Range = { seed: number; size: number };
type Pair = Range & { by: 'first' | 'primary'; groups: [Context, Context] };
type Filter = Range & { by: 'condition'; condition: string; context: GenContext };
type Sample = Pair | Filter;
type Counts = Record<string, number>;
type Part = { start: number; end: number; counts: [Counts, Counts]; patients: Patient[] };
const seasons = ['winter', 'spring', 'summer', 'autumn'] as const;

function collect(sample: Sample, start: number, end: number): Part {
  const part: Part = { start, end, counts: [{}, {}], patients: [] };
  for (let i = start; i < end; i++) {
    const seed = sample.seed + i;
    if (sample.by === 'condition') {
      const patient = generatePatient(db, seed, sample.context);
      if (patient.truth.conditions.some(c => c.id === sample.condition)) part.patients.push(patient);
      continue;
    }
    for (const [group, context] of sample.groups.entries()) {
      const patient = generatePatient(db, seed, { ...context, season: seasons[i % 4] });
      const conditions = patient.truth.conditions;
      const id = sample.by === 'first' ? conditions[0].id : conditions.find(c => c.role === 'primary')!.id;
      const count = part.counts[group];
      count[id] = (count[id] ?? 0) + 1;
    }
  }
  return part;
}

if (import.meta.main) {
  const [sample, start, end] = process.argv.slice(2);
  console.log(JSON.stringify(collect(JSON.parse(sample), Number(start), Number(end))));
}

async function parts(sample: Sample): Promise<Part[]> {
  const jobs = Math.min(4, availableParallelism(), sample.size);
  if (jobs === 1) return [collect(sample, 0, sample.size)];
  const boundary = (j: number) => Math.floor(j * sample.size / jobs);
  return Promise.all(Array.from({ length: jobs }, async (_, j) => {
    const start = boundary(j), end = boundary(j + 1);
    const proc = Bun.spawn([process.execPath, import.meta.path, JSON.stringify(sample), String(start), String(end)],
      { stdout: 'pipe', stderr: 'inherit' });
    const output = await new Response(proc.stdout).text();
    const exit = await proc.exited;
    if (exit !== 0) throw new Error(`Выборка ${j + 1} из ${jobs}, код выхода ${exit}`);
    const part: Part = JSON.parse(output);
    if (part.start !== start || part.end !== end) throw new Error('Чужой отрезок выборки');
    return part;
  }));
}

export async function withCondition(sample: Filter) {
  return (await parts(sample)).flatMap(part => part.patients);
}

export async function countPair(sample: Pair) {
  const chunks = await parts(sample);
  return sample.groups.map((_, group) => {
    const count: Counts = {};
    for (const part of chunks) {
      for (const [id, n] of Object.entries(part.counts[group])) count[id] = (count[id] ?? 0) + n;
    }
    if (Object.values(count).reduce((a, b) => a + b, 0) !== sample.size) throw new Error('Неполная выборка');
    return count;
  });
}
