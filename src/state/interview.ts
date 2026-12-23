// «Летучка», расспрос. Пары подобраны на базе 88 по тому, что видит игрок.
// У одного и того же пациента разные ответы дают рост разным версиям.
// Это ставка на изменение оценки после ответа, а не угадывание диагноза.
import { db } from '@/content';
import { T } from '@/i18n';
import { createVisit } from './visit';

const interviews: [number, string, string][] = [
  [2, 'urinary', 'back'],
  [94, 'complaints', 'nose'],
  [27, 'abdomen', 'nose'],
  [41, 'complaints', 'abdomen'],
  [3, 'onset', 'complaints'],
  [48, 'back', 'complaints'],
  [6, 'nose', 'complaints'],
  [35, 'urinary', 'complaints'],
  [90, 'general', 'complaints'],
  [47, 'complaints', 'onset'],
  [16, 'headache', 'complaints'],
  [93, 'complaints', 'back'],
];

export const interviewCount = interviews.length;

export type Path = 0 | 1;
export const otherPath = (n: Path) => n === 0 ? 1 : 0;

export function interview(number: number, topic?: Path, guess?: Path) {
  const [seed, left, right] = interviews[number % interviews.length];
  const visit = createVisit(seed);
  const { title, portrait, complaints, hints } = visit.view();
  const pair = hints.slice(0, 2);
  if (number % 3 === 1) pair.reverse();
  const order = Math.floor(number / interviews.length) % 2 === 0 ? [left, right] : [right, left];
  const topics = order.map(key => {
    const id = 'exam.ask_' + key;
    return { id, question: T.spikes.talk.questions[id], minutes: db.exams[id].time.procedure };
  });
  const patient = { title, portrait, complaints: complaints.map(c => c.text), pair, topics };
  if (topic === undefined) return { ...patient, reply: undefined, review: undefined };
  for (const h of pair) visit.toggleHypothesis(h.id);
  visit.act(topics[topic].id);
  const { groups, minutesSpent, differential } = visit.view();
  const lines = groups[0].lines;
  const keys = new Set(lines.map(l => l.f));
  const moves = pair.map(h => {
    const post = differential.find(d => d.id === h.id)!;
    const after = post.outOf10 ?? h.outOf10;
    return { name: h.name, before: h.outOf10, after, delta: after - h.outOf10, post };
  });
  const winner: Path = moves[0].delta > moves[1].delta ? 0 : 1;
  const alternatives = [0, 1] as const;
  // Сначала факты из данного ответа по обеим версиям в порядке беседы.
  // Короткий пересказ не выдаёт решение ни порядком версий, ни оценкой.
  const highlights = new Set<string>();
  for (const i of alternatives) {
    const { pro, con } = moves[i].post;
    for (const evidence of [pro, con]) {
      const first = evidence.find(e => keys.has(e.f));
      if (first) highlights.add(first.f);
    }
  }
  const excerpts = lines.filter(l => highlights.has(l.f));
  const reply = {
    question: topics[topic].question, minutesSpent, all: lines.map(l => l.text),
    brief: (excerpts.length > 0 ? excerpts : lines.slice(0, 3)).map(l => l.text),
  };
  if (guess === undefined) return { ...patient, reply, review: undefined };
  const evidence = moves[winner].post.pro.find(e => keys.has(e.f));
  const against = moves[otherPath(winner)].post.con.find(e => keys.has(e.f));
  const scored = moves[winner].delta > 0 && moves[otherPath(winner)].delta <= 0;
  const review = {
    correct: scored ? guess === winner : undefined, winner, guess,
    values: moves.map(({ name, before, after }) => ({ name, before, after })),
    evidence: evidence ? { name: moves[winner].name, text: evidence.text } : undefined,
    against: against ? { name: moves[otherPath(winner)].name, text: against.text } : undefined,
  };
  return { ...patient, reply, review };
}

export type InterviewReview = NonNullable<ReturnType<typeof interview>['review']>;
