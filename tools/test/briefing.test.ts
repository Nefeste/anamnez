import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Briefing, beginPractice, briefingStore, finishPart, freshBriefing, sequence, validBriefing } from '../../src/state/briefing';
import { memoryStore } from '../../src/state/saves';
import { interview } from '../../src/state/interview';

test('из результатов повторяется только нужный шаг. Прерывание, отмена и повтор не двигают счёт или номер партии', async () => {
  const b = freshBriefing(2);
  const result = finishPart(finishPart(finishPart(b, false), true), false, true);
  expect(beginPractice(b, 0)).toBe(b);
  for (const i of [1, 2, 3, -1, 0.5]) expect(beginPractice(result, i)).toBe(result);
  const step = beginPractice(result, 0);
  expect(step.practice).toBe(0);
  expect(sequence(step.number)[step.practice!]).toBe('lab');
  expect(validBriefing({ ...step, practice: 2 })).toBe(false);
  const during = { ...step, lab: { order: [2, 0], checked: false } };
  expect(finishPart(during, undefined)).toEqual(result);
  const raw = memoryStore();
  const a = briefingStore(raw);
  await a.open();
  a.change(a.snapshot().value!, during);
  await a.saved();
  const after = briefingStore(raw);
  await after.open();
  expect(after.snapshot().value).toEqual(during);
  const better = finishPart(after.snapshot().value!, true);
  expect(better).toEqual({ ...result, corrected: [2, 0] });
  expect(beginPractice(better, 0)).toBe(better);
});

test('исправлены две ошибки из трёх. Счёт 0 из 3, исправления и первая схема переживают возврат', async () => {
  const st = memoryStore();
  st.files.set('briefing.json', readFileSync(join(import.meta.dir, 'fixtures/saves/briefing-v1.json'), 'utf8'));
  const old = briefingStore(st);
  await old.open();
  const loaded = old.snapshot().value!;
  expect(loaded.results).toEqual([false]);
  expect(loaded.corrected).toEqual([]);
  expect(loaded.film.pin?.x).toBe(0.61);
  const film = finishPart(loaded, false, true);
  const result = finishPart(film, false, true);
  expect(result.results).toEqual([false, false, false]);
  expect(result.corrected).toEqual([1, 2]);
  old.change(loaded, film);
  old.change(film, result);
  await old.saved();
  const store = briefingStore(st);
  await store.open();
  expect(store.snapshot().value).toEqual(result);
  expect(JSON.parse(st.files.get('briefing.json')!).schemaVersion).toBe(3);
  expect(store.snapshot().value?.deck).toBe('initial');
  expect(validBriefing({ ...result, corrected: [1, 1] })).toBe(false);
  expect(validBriefing({ ...result, corrected: [3] })).toBe(false);
  expect(validBriefing({ ...result, results: [false, true, false] })).toBe(false);
  expect(finishPart(freshBriefing(), true, true).corrected).toEqual([]);
  expect(finishPart(freshBriefing(), undefined, true).results).toEqual([null]);
});

test('после обновления прежний расспрос и тренировка сохраняют вопросы. Новый набор начинается со следующей партии', async () => {
  const raw = memoryStore();
  raw.files.set('briefing.json', readFileSync(join(import.meta.dir, 'fixtures/saves/briefing-v2.json'), 'utf8'));
  const old = briefingStore(raw);
  await old.open();
  const loaded = old.snapshot().value!;
  expect(loaded.deck).toBe('initial');
  expect(loaded.practice).toBe(1);
  expect(loaded.talk).toEqual({ topic: 1, previous: 1 });
  const continuing = interview(loaded.number, loaded.talk.topic, loaded.talk.guess, loaded.deck);
  expect(continuing.topics.map(m => m.finding)).toEqual(['sym.cough_long', 'sym.dyspnea']);
  expect(continuing.review).toBeUndefined();
  const result = finishPart(loaded, true);
  expect(result.corrected).toEqual([1]);
  expect(result.results).toEqual([true, false, true]);
  old.change(loaded, result);
  await old.saved();
  const restart = briefingStore(raw);
  await restart.open();
  expect(restart.snapshot().value).toEqual(result);
  expect(result.deck).toBe('initial');
  expect(freshBriefing(result.number + 1).deck).toBe('mixed');
  expect(validBriefing({ ...loaded, deck: 'other' } as unknown as Briefing)).toBe(false);
});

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
