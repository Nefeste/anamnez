// Каждая карточка — две разные подсказки того же пациента. Отобраны по базе 88.
// При обновлении базы проверяются обе ветви каждой карточки. Секрет диагноза не нужен.
import { T } from '@/i18n';
import { clueView } from './visit';

type Clue = [string, string];
// У записанной партии нельзя менять пациента и расположение вопросов.
const questions = {
  491: [['back', 'sym.pain_movement'], ['complaints', 'sym.chills']],
  156: [['headache', 'sym.photophobia'], ['complaints', 'sym.myalgia']],
  594: [['onset', 'sym.cough_long'], ['complaints', 'sym.dyspnea']],
  128: [['chest_pain', 'sym.sweating'], ['general', 'sym.appetite_high']],
  85: [['abdomen', 'sym.anorexia'], ['abdomen', 'sym.bloating']],
  3: [['nose', 'sym.nasal_long'], ['onset', 'sym.abrupt_onset']],
  506: [['general', 'sym.polyuria'], ['abdomen', 'sym.anorexia']],
  117: [['general', 'sym.fatigue'], ['onset', 'sym.abrupt_onset']],
  559: [['abdomen', 'sym.nausea'], ['back', 'sym.pain_movement']],
  70: [['onset', 'sym.abrupt_onset'], ['complaints', 'sym.dyspnea']],
  90: [['complaints', 'sym.chills'], ['general', 'sym.fatigue']],
  39: [['nose', 'sym.purulent_nasal'], ['nose', 'sym.anosmia']],
  44: [['complaints', 'sym.rhinorrhea'], ['complaints', 'sym.myalgia']],
  356: [['abdomen', 'sym.anorexia'], ['general', 'sym.fatigue']],
  29: [['back', 'sym.sciatica'], ['complaints', 'sym.headache']],
  72: [['nose', 'sym.double_worsening'], ['nose', 'sym.nasal_congestion']],
  473: [['complaints', 'sym.rhinorrhea'], ['nose', 'sym.nasal_long']],
  13: [['back', 'sym.pain_movement'], ['back', 'sym.sciatica']],
  2: [['abdomen', 'sym.nausea'], ['general', 'sym.fatigue']],
  184: [['complaints', 'sym.headache'], ['abdomen', 'sym.nausea']],
  221: [['complaints', 'sym.chills'], ['complaints', 'sym.headache']],
  126: [['general', 'sym.fatigue'], ['abdomen', 'sym.nausea']],
  503: [['nose', 'sym.purulent_nasal'], ['nose', 'sym.double_worsening']],
  563: [['nose', 'sym.anosmia'], ['complaints', 'sym.dyspnea']],
  622: [['complaints', 'sym.myalgia'], ['complaints', 'sym.headache']],
  623: [['back', 'sym.pain_movement'], ['complaints', 'sym.headache']],
  627: [['general', 'sym.fatigue'], ['nose', 'sym.nasal_congestion']],
  657: [['back', 'sym.pain_movement'], ['onset', 'sym.abrupt_onset']],
  677: [['complaints', 'sym.chills'], ['complaints', 'sym.rhinorrhea']],
  739: [['nose', 'sym.nasal_long'], ['nose', 'sym.purulent_nasal']],
} satisfies Record<number, [Clue, Clue]>;

const decks = {
  initial: [491, 156, 594, 128, 85, 3, 506, 117, 559, 70, 90, 39, 44, 356, 29, 72],
  // Иногда второй факт помогает той же версии, но с другой силой. Чередуем
  // такие задачи с прежними. Выбор противоположной кнопки срабатывает не всегда.
  mixed: [
    491, 156, 473, 128, 90, 184, 70, 506, 3, 126, 85, 503,
    44, 559, 563, 117, 13, 356, 72, 221, 39, 594, 29, 2,
  ],
  // Первые три беседы знакомы. Затем между старыми случаями встречаются
  // шесть новых. Соседние пациенты не повторяют ни вопрос, ни версию.
  contrast: [
    491, 156, 473, 622, 90, 13, 128, 739, 563, 559,
    356, 221, 657, 44, 506, 117, 594, 677, 503, 2,
    3, 85, 623, 72, 126, 39, 29, 627, 70, 184,
  ],
} as const;

export type InterviewDeck = keyof typeof decks;
export const currentDeck = 'contrast';
export const interviewCount = decks[currentDeck].length;

// Номера в исходном наборе, начиная с единицы. В шестой партии близкие версии,
// в первых десяти нет одинаковых пар. Прежняя партия сохраняет свои позиции.
const coursePositions = [
  1, 2, 3, 4, 5, 19, 7, 8, 15, 17,
  11, 12, 13, 14, 22, 16, 10, 18, 6, 20,
  21, 23, 9, 24, 25, 26, 27, 28, 29, 30,
];

export function coursePatient(number: number) {
  const index = number % interviewCount;
  return number - index + coursePositions[index] - 1;
}

export type Path = 0 | 1;
export const otherPath = (n: Path) => n === 0 ? 1 : 0;

export function interview(number: number, topic?: Path, guess?: Path, deck: InterviewDeck = currentDeck) {
  const seeds = decks[deck];
  const pass = Math.floor(number / seeds.length);
  const seed = seeds[number % seeds.length];
  const [left, right] = questions[seed];
  const { title, portrait, complaints, hints } = clueView(seed);
  const pair = hints.slice(0, 2);
  // После полного круга меняются местами вопросы, ещё через круг и сами версии.
  const flip = deck !== 'initial' && Math.floor(pass / 2) % 2 === 1;
  if ((number % 3 === 1) !== flip) pair.reverse();
  const order = pass % 2 === 0 ? [left, right] : [right, left];
  const topics = order.map(([exam, finding]) => ({
    id: 'exam.ask_' + exam, finding,
    // В этой беседе обе жалобы уже названы. Ответ отрицает только их длительность.
    question: seed === 739 && finding === 'sym.nasal_long' ? T.briefing.nasalDuration : T.briefing.questions[finding],
  }));
  const intro = complaints.map(c => c.text);
  // На первой карточке два соседних высказывания про одно место читаются как два разных признака.
  if (seed === 491 && complaints[0]?.f === 'sym.back_pain' && complaints[1]?.f === 'sym.flank_pain') {
    intro.splice(0, 2, T.briefing.firstBack);
  }
  const patient = { title, portrait, complaints: intro, pair, topics };
  if (topic === undefined) return { ...patient, reply: undefined, review: undefined };
  const { id, question, finding } = topics[topic];
  const { results, differential } = clueView(seed, { exam: id, finding, pair: pair.map(h => h.id) });
  const reply = { question, answer: results.map(l => l.text).join('. ') };
  if (guess === undefined) return { ...patient, reply, review: undefined };
  const moves = pair.map(h => {
    const post = differential.find(d => d.id === h.id)!;
    const after = post.outOf10 ?? h.outOf10;
    return { name: h.name, before: h.outOf10, after, delta: after - h.outOf10, post };
  });
  const winner: Path = moves[0].delta > moves[1].delta ? 0 : 1;
  const rival = otherPath(winner);
  const evidence = moves[winner].post.pro.find(e => e.f === finding);
  const against = moves[rival].delta < 0 ? moves[rival].post.con.find(e => e.f === finding) : undefined;
  const scored = moves[winner].delta > 0 && moves[rival].delta <= 0 && !!(evidence || against);
  const review = {
    correct: scored ? guess === winner : undefined, winner, guess,
    estimate: moves[winner].post.estimate,
    values: moves.map(({ name, before, after }) => ({ name, before, after })),
    evidence: evidence ? { name: moves[winner].name, text: evidence.text } : undefined,
    against: against ? { name: moves[rival].name, text: against.text } : undefined,
  };
  return { ...patient, reply, review };
}

export type InterviewReview = NonNullable<ReturnType<typeof interview>['review']>;

export type CheckChoice = Path | 'tie';

/** До второго ответа известен только первый разрыв. Не предлагать то,
 * чего с ним не может случиться даже теоретически на шкале 0–10. */
export function forecastChoices(gap?: number): CheckChoice[] {
  if (gap === 0) return ['tie', 1];
  if (gap === 10) return ['tie', 0];
  return ['tie', 0, 1];
}

/** Сравниваем только видимые очки. Более сильный довод может сузить разрыв,
 * если очки получила отстающая версия. Случай смены лидера считаем отдельно. */
export function explainGap(a: InterviewReview, b: InterviewReview) {
  if (a.correct === undefined || b.correct === undefined || a.winner !== b.winner) return;
  const winner = a.winner;
  const rival = otherPath(winner);
  const x = a.values[winner], y = b.values[winner];
  if (x.after === y.after || x.before !== y.before || a.values[rival].after !== b.values[rival].after) return;
  const fixed = a.values[rival].after;
  const larger = Math.max(x.after, y.after), smaller = Math.min(x.after, y.after);
  return {
    name: x.name, before: x.before, larger, smaller, fixed,
    effect: larger <= fixed ? 'closer' : smaller >= fixed ? 'wider' : 'overtook',
  } as const;
}

/** Сравниваем только открытые целые очки. У второй ветви тот же старт,
 * поэтому ответы можно сопоставить напрямую. Проверка не меняет зачёт. */
export function interviewCheck(now: InterviewReview, first?: InterviewReview, choice?: CheckChoice) {
  if (now.correct === undefined || (first && first.correct === undefined)) return;
  const gap = (review: InterviewReview) => Math.abs(review.values[0].after - review.values[1].after);
  const left = first ? gap(first) : now.values[0].after;
  const right = first ? gap(now) : now.values[1].after;
  const winner: CheckChoice = left === right ? 'tie' : left > right ? 0 : 1;
  return {
    kind: first ? 'gap' as const : 'leader' as const,
    answer: choice === undefined ? undefined : { choice, winner, correct: choice === winner, left, right },
  };
}
