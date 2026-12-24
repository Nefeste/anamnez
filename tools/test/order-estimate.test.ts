import { expect, test } from 'bun:test';
import { createVisit } from '../../src/state/visit';
import { orderEstimate, firstInLine } from '../../src/state/orderEstimate';

const picked = ['exam.xray_chest', 'exam.cbc', 'exam.sputum_afb'];
const earlier = [picked[2], picked[0], picked[1]];
const seed = 3705885060;
const setup = () => {
  const v = createVisit(seed, { season: 'winter' });
  for (const key of ['ask_onset', 'ask_complaints', 'ask_general', 'glucometer', 'ask_abdomen']) v.act('exam.' + key);
  expect(v.view().clock).toBe('08:12');
  return v;
};

test('порядок трёх обследований. Часы, цена и сроки до отправки совпадают с шестью живыми приёмами', () => {
  for (const list of [picked, earlier, [picked[0], picked[2], picked[1]], [picked[1], picked[0], picked[2]],
    [picked[1], picked[2], picked[0]], [...picked].reverse()]) {
    const v = setup();
    const before = v.view();
    const preview = orderEstimate(before.clockMinutes, list);
    expect(preview.free).toBe('08:37');
    expect(preview.procedure).toBe(25);
    if (list === picked) expect([preview.first, preview.last, preview.elapsed]).toEqual(['08:47', '09:37', 85]);
    if (list === earlier) expect([preview.first, preview.last, preview.elapsed]).toEqual(['08:52', '09:17', 65]);
    expect(v.view()).toBe(before);
    for (const exam of list) v.act(exam);
    const paid = v.view();
    expect(paid.clock).toBe(preview.free);
    expect(paid.money).toBe(1900);
    expect(paid.pending.map(p => p.at)).toEqual([...preview.items].sort((a, b) => a.offset - b.offset).map(r => r.ready));
    for (const row of preview.items) expect(paid.pending.find(p => p.exam === row.exam)?.at).toBe(row.ready);
    v.waitForResults();
    expect(v.view().clock).toBe(preview.first);
    while (v.view().pending.length) v.waitForResults();
    expect(v.view().clock).toBe(preview.last);
  }
}, 60000);

test('предварительный порядок не теряет отметок и не меняет оригинал, работа после полуночи видна', () => {
  const copy = [...picked];
  expect(firstInLine(copy, picked[2])).toEqual(earlier);
  expect(copy).toEqual(picked);
  expect(firstInLine(copy, 'exam.egd')).toEqual(copy);
  expect(firstInLine(copy, picked[0])).toEqual(copy);
  const one = orderEstimate(23 * 60 + 52, ['exam.cbc']);
  expect([one.free, one.first, one.last]).toEqual(['23:57', '00:37', '00:37']);
  expect(one.nextDay).toBe(true);
  const two = orderEstimate(480, ['exam.hba1c', 'exam.glucose_lab']);
  expect([two.free, two.first, two.last, two.elapsed]).toEqual(['08:10', '08:50', '09:35', 95]);
  expect(orderEstimate(480, []).elapsed).toBe(0);
  const now = orderEstimate(480, ['exam.glucometer']);
  expect(now.last).toBe(now.free);
});

test('24 декабря. Неопределённость отделена от принятой реплики и воспроизводит обе проверки, затем три', () => {
  const v = createVisit(seed, { season: 'winter' });
  v.act('exam.ask_onset');
  const first = v.view().groups[0];
  expect(first.conflict?.map(a => a.text)).toEqual(['Кашель — всего несколько дней', 'Кашель четвёртую неделю не проходит']);
  v.act('exam.ask_complaints');
  for (const g of v.view().groups) {
    expect(g.conflict?.map(a => a.text)).toEqual([...first.conflict!.map(c => c.text), 'Кашля нет']);
    expect(g.conflict?.[2].exam).toBe('exam.ask_complaints');
    expect(g.lines.some(l => g.conflict?.some(c => c.f === l.f))).toBe(false);
  }
  const w = createVisit(seed, { season: 'winter' });
  w.act('exam.ask_complaints');
  w.act('exam.ask_onset');
  expect(w.view().groups.every(g => !g.conflict)).toBe(true);
  expect(w.view().groups.some(g => g.lines.some(l => l.text === 'Кашля нет'))).toBe(true);
}, 30000);
