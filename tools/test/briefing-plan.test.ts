import { expect, test } from 'bun:test';
import { BONE_ASPECT } from '../../src/render/xray/boneGeometry';
import { XRAY_ASPECT } from '../../src/render/xray/chestGeometry';
import { ABDOMEN_ASPECT } from '../../src/render/xray/abdomenGeometry';
import { inside } from '../../src/render/xray/marks';
import { beginPractice, briefingStore, finishPart, freshBriefing, validBriefing } from '../../src/state/briefing';
import { activePin, backgroundArc, checkFilm, filmCount, filmTask, patchMiss, suggestedPin } from '../../src/state/film';
import { coursePatient, explainGap, forecastChoices, interview, interviewCount } from '../../src/state/interview';
import { independentPlan, moveEarlier } from '../../src/state/lab';
import { memoryStore } from '../../src/state/saves';

test('первые три очереди показывают расчёт. Его открытие переживает выход, другую задачу и повтор', async () => {
  for (let n = 0; n < 60; n++) {
    expect(independentPlan(n, 'classic')).toBe(false);
    expect(independentPlan(n, 'course')).toBe(n >= 3);
  }
  const ready = freshBriefing(5);
  const current = { ...ready, planShown: true as const, lab: { order: [0], checked: false } };
  expect(validBriefing(current)).toBe(true);
  expect(validBriefing({ ...current, number: 1 })).toBe(false);
  expect(validBriefing({ ...current, programme: 'classic' })).toBe(false);
  const raw = memoryStore();
  const a = briefingStore(raw);
  await a.open();
  a.change(a.snapshot().value!, current);
  await a.saved();
  const b = briefingStore(raw);
  await b.open();
  expect(b.snapshot().value).toEqual(current);
  const completed = finishPart(finishPart(finishPart(current, true), false), true);
  const corrected = finishPart(beginPractice(completed, 1), true);
  expect(corrected.results).toEqual([true, false, true]);
  expect(corrected.corrected).toEqual([1]);
  expect(corrected.planShown).toBe(true);
  expect(freshBriefing(6).planShown).toBeUndefined();
});

test('проверка всегда относится к видимому месту, двойное касание и промах мимо снимка старую точку не меняют', () => {
  const before = { x: .64, y: .18 }, aim = { x: .24, y: .15 };
  const mark = filmTask(5)!.mark;
  expect(activePin(undefined, aim)).toEqual(aim);
  expect(activePin(before, { x: -0.01, y: .2 })).toBeUndefined();
  expect(activePin(before)).toBe(before);
  expect(checkFilm(mark, activePin(before, aim), ABDOMEN_ASPECT)).toBe(true);
  expect(checkFilm(mark, activePin(before), ABDOMEN_ASPECT)).toBe(false);
});

test('предложенные кольца надо и переносить, и оставлять. Ни одного спорного попадания с допуском', () => {
  const placed = [], accepted = [];
  for (let n = 0; n < filmCount; n++) {
    expect(suggestedPin(n, 'classic')).toBeUndefined();
    const pin = suggestedPin(n, 'course');
    expect(suggestedPin(n + filmCount, 'course')).toEqual(pin);
    if (!pin) continue;
    placed.push(n + 1);
    const { mark, image } = filmTask(n)!;
    const aspect = image.kind === 'bone' ? BONE_ASPECT[image.view] :
      image.kind === 'abdomen' ? ABDOMEN_ASPECT : XRAY_ASPECT;
    const hit = checkFilm(mark, pin, aspect);
    expect({ n, hit }).toEqual({ n, hit: mark.area.outlines.some(p => inside([pin.x, pin.y], p)) });
    if (hit) accepted.push(n + 1);
  }
  expect(placed).toEqual([3,4,6,8,9,11,13,16]);
  expect(accepted).toEqual([4,8,9,13]);
}, 30000);

test('в шестой беседе есть близкая пара и ничья. При перестановке никто не потерян, нет соседних повторов', () => {
  const run = (n: number) => interview(coursePatient(n));
  expect(run(5)).toEqual(interview(18));
  expect(run(18)).toEqual(interview(5));
  const v = interview(coursePatient(5), 1, 1).review!;
  expect(v.values.map(h => h.after)).toEqual([5,5]);
  for (let j=0; j<4; j++) {
    const indices = Array.from({ length: interviewCount }, (_, n) => n + j * interviewCount);
    expect(indices.map(coursePatient).sort((a, b) => a-b)).toEqual(indices);
  }
  expect(new Set(Array.from({ length: 10 }, (_, i) =>
    run(i).pair.map(h => h.id).sort().join('/'))).size).toBe(10);
  let prev = run(interviewCount - 1);
  for (let n=0; n<interviewCount; n++) {
    const now = run(n);
    expect(now.topics.some(a => prev.topics.some(b => a.finding === b.finding))).toBe(false);
    expect(now.pair.some(a => prev.pair.some(b => a.id === b.id))).toBe(false);
    prev = now;
  }
}, 30000);

test('рост на два вместо одного сократил отставание. Разбор верен при обмене путей и отсутствии зачёта', () => {
  const first = interview(3, 0, 1).review!;
  const next = interview(3, 1, 0).review!;
  expect(explainGap(first, next)).toMatchObject({ before: 1, larger: 3, smaller: 2, fixed: 7, effect: 'closer' });
  expect(explainGap(next, first)).toEqual(explainGap(first, next));
  expect(explainGap({ ...first, correct: undefined }, next)).toBeUndefined();
  expect(explainGap(first, first)).toBeUndefined();
  expect(explainGap(interview(0, 0, 0).review!, interview(0, 1, 1).review!)).toBeUndefined();
});

test('верхний гладкий полукруг из 11.1 не принимается за одну из заштрихованных дуг', () => {
  const levels = filmTask(3)!;
  const upper = { x: .68, y: .195 };
  expect(backgroundArc(levels.image, upper)).toBe(true);
  expect(checkFilm(levels.mark, upper, ABDOMEN_ASPECT)).toBe(false);
  const moved = { x: .3, y: .58 };
  expect(backgroundArc(levels.image, moved)).toBe(false);
  expect(checkFilm(levels.mark, moved, ABDOMEN_ASPECT)).toBe(true);
  expect(backgroundArc(filmTask(5)!.image, { x: .64, y: .18 })).toBe(true);
  expect(backgroundArc(filmTask(0)!.image, upper)).toBe(false);
});

test('лидера можно предсказать до ответа только в текущей беседе. Прогноз ещё не результат', async () => {
  const value = freshBriefing(3);
  const talk = { topic: 0, forecast: 0 } as const;
  expect(validBriefing({ ...value, talk })).toBe(true);
  expect(validBriefing({ ...value, talk: { ...talk, forecast: 'tie' } })).toBe(true);
  expect(validBriefing({ ...value, talk: { forecast: 1 } })).toBe(false);
  expect(validBriefing({ ...value, talk: { ...talk, guess: 0 } })).toBe(false);
  expect(validBriefing({ ...value, talk, programme: 'classic' })).toBe(false);
  expect(validBriefing({ ...value, talk, results: [true] })).toBe(false);
  expect(validBriefing({ ...freshBriefing(), talk })).toBe(false);
  const raw = memoryStore();
  const store = briefingStore(raw);
  await store.open();
  store.change(store.snapshot().value!, { ...value, talk });
  await store.saved();
  const again = briefingStore(raw);
  await again.open();
  expect(again.snapshot().value).toEqual({ ...value, talk });
  expect(finishPart({ ...value, talk: { topic: 0, guess: 1, check: 0 } }, true)).toEqual({ ...value, opening: { topic: 0, guess: 1 }, results: [true] });
});

test('перестановка двух соседей сохраняет все остальные пробы и не меняет исходный массив', () => {
  const old = [0, 1, 2];
  const next = moveEarlier(old, 1);
  expect(next).toEqual([1, 0, 2]);
  expect(old).toEqual([0, 1, 2]);
  expect(moveEarlier(next, 1)).toEqual(old);
  expect(moveEarlier([1, 0, 2, 3], 3)).toEqual([1, 0, 3, 2]);
  for (const index of [-1, 0, 2.5, 3, NaN]) expect(moveEarlier(old, index)).toBe(old);
});

test('при ничьей разрыв не может уменьшиться, при максимуме вырасти', () => {
  expect(forecastChoices()).toEqual(['tie', 0, 1]);
  expect(forecastChoices(0)).toEqual(['tie', 1]);
  expect(forecastChoices(10)).toEqual(['tie', 0]);
  for (let n = 1; n < 10; n++) expect(forecastChoices(n)).toEqual(['tie', 0, 1]);
});

test('обе доли уже показанных версий относятся к тем же ответам. До выбора оценка недоступна', () => {
  for (const [n, p, q] of [[3, 27, 22], [5, 27, 48]]) {
    const index = coursePatient(n);
    for (const i of [0, 1] as const) {
      const question = interview(index, i);
      expect(question.review).toBeUndefined();
      expect(question.pair.every(h => h.estimate === undefined)).toBe(true);
      const a = interview(index, i, 0).review!;
      const b = interview(index, i, 1).review!;
      expect(a.estimate).toEqual(b.estimate);
      const percent = i ? q : p;
      expect(a.estimate?.confidence).toBe(percent);
      expect(a.values[a.winner].after).toBe(Math.round(percent / 10));
    }
  }
});

test('второй снимок 11.2. Подсказки после промаха над целями и между ними различаются', () => {
  const m = filmTask(1)!.mark;
  const convert = (x: number, y: number) => ({ x: .5 + (x - 180) / (333 / XRAY_ASPECT), y: (y - 177) / 333 });
  const upper = convert(127,261), gap = convert(180,368);
  expect(checkFilm(m, upper, XRAY_ASPECT)).toBe(false);
  expect(patchMiss(m,upper)).toBe('above');
  expect(checkFilm(m, gap, XRAY_ASPECT)).toBe(false);
  expect(patchMiss(m,gap)).toBe('between');
  expect(checkFilm(m, convert(107,368), XRAY_ASPECT)).toBe(true);
  expect(checkFilm(m, convert(258,379), XRAY_ASPECT)).toBe(true);
  expect(patchMiss(filmTask(4)!.mark, upper)).toBeUndefined();
});
