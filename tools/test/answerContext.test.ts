import { expect, test } from 'bun:test';
import { replyContext } from '../../src/state/caseView';
import { createVisit } from '../../src/state/visit';
import { T } from '../../src/i18n';

test('отрицательная подробность не сообщает о событии, которого в расспросе или на снимке не было', () => {
  for (const [main, detail] of [
    ['sym.hematemesis', 'hx.vomiting_before_blood'], ['img.egd_ulcer', 'img.egd_stigmata'],
    ['sym.chest_pain_exertion', 'hx.angina_progressive'], ['sym.chest_pain_exertion', 'hx.angina_low_threshold'],
  ]) {
    const no = { f: detail, shown: false };
    const yes = { f: detail, shown: true };
    const denied = replyContext([{ f: main, shown: false }]);
    expect(replyContext([]).visible(no)).toBe(false);
    expect(denied.visible(no)).toBe(false);
    expect(denied.visible(yes)).toBe(true);
    expect(denied.text(yes, 'X')).toBe(T.spikes.talk.conflict('X'));
    const seen = replyContext([{ f: main, shown: true }]);
    expect(seen.visible(no)).toBe(true);
    expect(seen.text(yes, 'X')).toBe('X');
  }
  expect(replyContext([]).text({ f: 'img.egd_bleeding', shown: false }, 'X')).toBe(T.spikes.talk.noBleedingNow);
  expect(replyContext([]).text({ f: 'img.egd_bleeding', shown: true }, 'X')).toBe('X');
  const abdominal = { f: 'sym.abdominal_pain', shown: false };
  expect(replyContext([]).visible(abdominal)).toBe(true);
  expect(replyContext([{ f: 'sym.epigastric_pain', shown: true }]).visible(abdominal)).toBe(false);
});

test('все представления реального ответа совпадают, цена вопроса и повтор остаются прежними', () => {
  const a = createVisit(18);
  a.act('exam.ask_abdomen');
  const { groups, results, minutesSpent } = a.view();
  expect(results.find(l => l.f === 'sym.hematemesis')?.shown).toBe(false);
  for (const set of [groups[0].lines, results]) expect(set.some(l => l.f === 'hx.vomiting_before_blood')).toBe(false);
  a.act('exam.ask_abdomen');
  expect(a.view().minutesSpent).toBe(minutesSpent);
  expect(a.view().groups.length).toBe(1);
});
