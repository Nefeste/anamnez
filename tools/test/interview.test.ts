import { expect, test } from 'bun:test';
import { interview, interviewCount, otherPath } from '../../src/state/interview';

test('на первом шаге нет ответа. Разные факты могут поменять лидера по приросту или помочь одной версии с разной силой', () => {
  const changed = new Set<number>();
  const seen = new Set<number>();
  const top = [0, 0];
  for (let n = 0; n < interviewCount; n++) {
    const start = interview(n);
    expect(seen.has(start.portrait.key)).toBe(false);
    seen.add(start.portrait.key);
    expect(start.reply).toBeUndefined();
    expect(start.pair.length).toBe(2);
    expect(start.review).toBeUndefined();
    const winners = new Set<number>();
    const gains = new Set<number>();
    const facts = new Set<string>();
    for (const i of [0, 1] as const) {
      const question = interview(n, i);
      expect(question.review).toBeUndefined();
      expect(question.reply!.answer.length).toBeGreaterThan(0);
      expect(question.reply!.question.endsWith('?')).toBe(true);
      expect(question.reply!.answer).not.toBe(question.reply!.question);
      expect(start.topics[0].finding).not.toBe(start.topics[1].finding);
      expect(question.pair).toEqual(start.pair);
      const { review: r, reply } = interview(n, i, 0);
      expect({ n, i, reason: !!(r!.evidence || r!.against) }).toEqual({ n, i, reason: true });
      expect(reply).toEqual(question.reply);
      expect(r!.evidence?.name).toBe(r!.values[r!.winner].name);
      expect(r!.correct).toBeDefined();
      expect(r!.values.filter(v => v.after > v.before).length).toBe(1);
      expect(r!.correct).toBe(r!.winner === 0);
      expect(interview(n, i, 1).review!.correct).toBe(!r!.correct);
      expect(interview(n + interviewCount, otherPath(i), 0).review).toEqual(r);
      expect(interview(n + 2 * interviewCount, i, 1).review!.correct).toBe(r!.correct);
      if (r!.winner === 0) top[i]++;
      facts.add(reply!.answer);
      const v = r!.values[r!.winner];
      gains.add(v.after - v.before);
      winners.add(r!.winner);
    }
    expect(facts.size).toBe(2);
    if (winners.size === 2) changed.add(start.portrait.key);
    else expect(gains.size).toBe(2);
  }
  const original = Array.from({ length: 16 }, (_, n) => interview(n, undefined, undefined, 'initial').portrait.key);
  expect(changed).toEqual(new Set(original));
  expect(seen.size - changed.size).toBe(8);
  expect(top).toEqual([12, 12]);
}, 60000);

test('следующий круг не угадывается по расположению кнопок. Повторяемость без записи в смену', () => {
  const game = interview(0);
  expect(interview(interviewCount).topics).toEqual([...game.topics].reverse());
  expect(interview(2 * interviewCount).pair).toEqual([...game.pair].reverse());
  expect(interview(4 * interviewCount)).toEqual(game);
  expect(interview(0)).toEqual(game);
});

test('на третьей летучке повтор прежнего выбора бывает верным. Перестановка вопросов меняет только порядок приростов', () => {
  // Формулировка про давность не должна подтверждать насморк до ответа на соседний вопрос.
  const first = interview(2);
  expect(first.topics[0].question).toMatch(/ли насморк/i);
  expect(first.topics[1].question).not.toMatch(/насморк/i);
  for (let pass = 0; pass < 4; pass++) {
    const n = pass * interviewCount + 2;
    const correct = pass < 2 ? 1 : 0;
    const gains = ([0, 1] as const).map(topic => {
      const view = interview(n, topic, correct);
      expect(view.review!.correct).toBe(true);
      const { before, after } = view.review!.values[correct];
      return after - before;
    });
    expect(gains).toEqual(pass % 2 ? [5, 1] : [1, 5]);
  }
}, 30000);
