import { expect, test } from 'bun:test';
import { BONE_ASPECT } from '../../src/render/xray/boneGeometry';
import { XRAY_ASPECT } from '../../src/render/xray/chestGeometry';
import { ABDOMEN_ASPECT } from '../../src/render/xray/abdomenGeometry';
import { inside } from '../../src/render/xray/marks';
import { beginPractice, briefingStore, finishPart, freshBriefing, validBriefing } from '../../src/state/briefing';
import { activePin, checkFilm, filmCount, filmTask, suggestedPin } from '../../src/state/film';
import { coursePatient, explainGap, interview, interviewCount } from '../../src/state/interview';
import { independentPlan } from '../../src/state/lab';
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
