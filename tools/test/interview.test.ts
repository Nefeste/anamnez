import { expect, test } from 'bun:test';
import { interview, interviewCount } from '../../src/state/interview';

test('на первом шаге нет ответа. Выбор одного признака ведёт к разным выводам', () => {
  for (let n = 0; n < interviewCount; n++) {
    const start = interview(n);
    expect(start.reply).toBeUndefined();
    expect(start.pair.length).toBe(2);
    expect(start.review).toBeUndefined();
    const winners = new Set<number>();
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
      winners.add(r!.winner);
    }
    expect(winners.size).toBe(2);
  }
}, 60000);

test('следующий круг не угадывается по расположению кнопок. Повторяемость без записи в смену', () => {
  const game = interview(0);
  expect(interview(interviewCount).topics).toEqual([...game.topics].reverse());
  expect(interview(0)).toEqual(game);
});
