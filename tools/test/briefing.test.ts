import { expect, test } from 'bun:test';
import { type Briefing, briefingStore, finishPart, freshBriefing, sequence, validBriefing } from '../../src/state/briefing';
import { memoryStore } from '../../src/state/saves';

test('партия меняет первую задачу и учитывает только первый ответ, подсказка без балла', () => {
  expect(sequence(0)).toEqual(['interview', 'film', 'lab']);
  expect(sequence(1)).toEqual(['film', 'lab', 'interview']);
  expect(sequence(2)).toEqual(['lab', 'interview', 'film']);
  expect(sequence(3)).toEqual(sequence(0));
  const a = finishPart(freshBriefing(), false);
  const b = finishPart(a, undefined);
  const end = finishPart(b, true);
  expect(end.results).toEqual([false, null, true]);
  expect(finishPart(end, true)).toBe(end);
});

test('повторное касание от прежнего экрана не записывает новое решение. После выхода возвращаются вопрос, метка и порядок', async () => {
  const st = memoryStore();
  const slot = briefingStore(st);
  await slot.open();
  const v = slot.snapshot().value!;
  const first = { ...v, talk: { topic: 0 as const } };
  slot.change(v, first);
  slot.change(v, finishPart(v, false));
  expect(slot.snapshot().value).toBe(first);
  const second = { ...finishPart(first, true), film: { pin: { x: 0.38, y: 0.5 } } };
  const third = { ...finishPart(second, false), lab: { order: [1, 0], checked: false } };
  let prev: Briefing = first;
  for (const value of [first, second, third]) {
    slot.change(prev, value);
    await slot.saved();
    const load = briefingStore(st);
    await load.open();
    expect(load.snapshot().value).toEqual(value);
    prev = value;
  }
  expect([...st.files.keys()].every(k => k.startsWith('briefing.'))).toBe(true);
  st.files.set('briefing.json', 'broken');
  const backup = briefingStore(st);
  await backup.open();
  expect(backup.snapshot().value).toEqual(second);
});

test('отказ записи не мешает доиграть. Очередь и отметка за пределами снимка из сломанного файла не принимаются', async () => {
  const st = memoryStore();
  const original = st.write;
  st.write = async () => { throw Error('full'); };
  const slot = briefingStore(st);
  await slot.open();
  const v = slot.snapshot().value!;
  const w = finishPart(v, true);
  slot.change(v, w);
  await slot.saved();
  expect(slot.snapshot()).toEqual({ value: w, unsaved: true });
  st.write = original;
  slot.change(w, finishPart(w, true));
  await slot.saved();
  expect(slot.snapshot().unsaved).toBe(false);
  expect(validBriefing({ ...v, film: { pin: { x: 0, y: 1.1 } } })).toBe(false);
  expect(validBriefing({ ...v, lab: { ...v.lab, order: [1, 1] } })).toBe(false);
  expect(validBriefing({ ...v, talk: { guess: 1 } })).toBe(false);
  expect(validBriefing({ ...v, results: [true, true, true, true] })).toBe(false);
});
