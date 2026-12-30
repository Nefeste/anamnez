import { expect, test } from 'bun:test';
import {
  type Briefing, type QueueStep, advanceBriefing, beginPractice, briefingStore, finishPart, freshBriefing,
  promoteSample, recentScore, undoSample, validBriefing,
} from '../../src/state/briefing';
import { labRound, permutations, projection } from '../../src/state/lab';
import { memoryStore } from '../../src/state/saves';

async function returnTo(b: Briefing) {
  const raw = memoryStore();
  const first = briefingStore(raw);
  await first.open();
  first.change(first.snapshot().value!, b);
  await first.saved();
  const again = briefingStore(raw);
  await again.open();
  return again.snapshot().value!;
}

test('отмена возвращает соседей, затем снимает последнюю добавленную пробу. После перезапуска тоже', async () => {
  const initial: QueueStep = { order:[2,0,1], checked:false };
  const later = promoteSample(initial,2,3);
  expect(later.order).toEqual([2,1,0]);
  expect([initial,later].map(v=>projection(labRound(1),v.order).end)).toEqual([15,18]);
  const run = { ...freshBriefing(1), lab:later, results:[true] };
  const restored = await returnTo(run);
  const before = undoSample(restored.lab);
  expect(before).toEqual(initial);
  expect(projection(labRound(1),before.order).end).toBe(15);
  expect(undoSample(before).order).toEqual([2,0]);
  expect(promoteSample(initial,2,4)).toBe(initial);
  expect(promoteSample(initial,0,3)).toBe(initial);
  const checked = { ...initial, checked:true, first:true };
  expect(undoSample(checked)).toBe(checked);
  expect(promoteSample(checked,1,3)).toBe(checked);
});

test('каждый обмен обратим во всех 24 и 6 раскладках, включая цепочку', () => {
  for(const size of [3,4]) for(const order of permutations(size)) {
    const original: QueueStep = { order, checked:false, first:false };
    let step = original;
    for(let slot=1; slot<size; slot++) {
      const updated = promoteSample(step,slot,size);
      expect(undoSample(updated)).toEqual(step);
      step=updated;
    }
    for(let n=1; n<size; n++) step=undoSample(step);
    expect(step).toEqual(original);
  }
  for(const swaps of [[0],[1,3],[2.5]]){
    const lab = {order:[2,0,1],checked:false,swaps};
    expect(validBriefing({...freshBriefing(),lab})).toBe(false);
  }
  expect(validBriefing({...freshBriefing(),lab:{order:[0],checked:false,swaps:[1]}})).toBe(false);
});

test('в итогах остаются первый вопрос и первый выбор, даже когда второй путь оказался правильным', async () => {
  const b = freshBriefing(3);
  const second = { ...b, talk: { topic:1 as const, guess:1 as const, previous:0 as const, check:'tie' as const, predicted:true as const } };
  const after = finishPart(second,false,true);
  expect(after.opening).toEqual({topic:0,guess:0});
  expect(after.results).toEqual([false]);
  expect(after.corrected).toEqual([0]);
  const done = finishPart(finishPart(after,undefined), true);
  const practice = await returnTo(beginPractice(done,1));
  const trained = finishPart(practice,true);
  expect(trained.opening).toEqual(after.opening);
  expect(trained.results).toEqual([false,null,true]);
  expect(advanceBriefing(practice)).toBe(practice);
  expect(advanceBriefing(after)).toBe(after);
  const next=advanceBriefing(trained);
  expect(next.recent).toEqual([1]);
  expect(next.opening).toBeUndefined();
  expect(next.planShown).toBeUndefined();
  expect(recentScore(next)).toBeUndefined();
  expect(validBriefing({...b,opening:after.opening})).toBe(false);
  expect(validBriefing({...b,talk:{predicted:true}})).toBe(false);
});

test('сумма первых попыток за последние десять, без повторной записи за просмотр и тренировку', async () => {
  let b=freshBriefing();
  for(let n=0; n<14; n++){
    const complete=finishPart(finishPart(finishPart(b,true),n!==0),true);
    expect(validBriefing(complete)).toBe(true);
    expect(complete.results).toHaveLength(3);
    if(n===0)expect(recentScore(complete)).toBeUndefined();
    if(n===1)expect(recentScore(complete)).toEqual({count:2,earned:5,max:6});
    if(n===9)expect(recentScore(await returnTo(complete))).toEqual({count:10,earned:29,max:30});
    if(n>=10)expect(recentScore(complete)).toEqual({count:10,earned:30,max:30});
    const previous = complete.recent?.slice() ?? [];
    b=advanceBriefing(complete);
    expect(complete.recent ?? []).toEqual(previous);
    expect(b.recent).toEqual([...previous,n===0?2:3].slice(-9));
    expect(b.recent).toHaveLength(Math.min(9,n+1));
  }
  for (const recent of [[-1],[1.5],[4],Array(10).fill(3)]) expect(validBriefing({...b,recent})).toBe(false);
  const fromOld = { ...freshBriefing(27,'mixed','classic'), results:[true,false,true] };
  expect(recentScore(fromOld)).toBeUndefined();
  expect(advanceBriefing(fromOld).recent).toEqual([2]);
});
