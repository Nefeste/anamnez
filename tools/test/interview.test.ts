import { expect, test } from 'bun:test';
import { interview, interviewCheck, interviewCount, otherPath } from '../../src/state/interview';

test('на первом шаге нет ответа. Разные факты могут поменять лидера по приросту или помочь одной версии с разной силой', () => {
  const changed = new Set<number>();
  const seen = new Set<number>();
  const top = [0, 0];
  const positions = { ahead: 0, behind: 0, tied: 0 };
  const comparisons = new Set<number | string>();
  const noDirect = new Set<number>();
  const pairs = new Set<string>();
  let neighbour = interview(interviewCount - 1);
  expect(interviewCount).toBe(30);
  for (let n = 0; n < interviewCount; n++) {
    const start = interview(n);
    expect(seen.has(start.portrait.key)).toBe(false);
    seen.add(start.portrait.key);
    expect(start.reply).toBeUndefined();
    expect(start.pair.length).toBe(2);
    expect(start.review).toBeUndefined();
    expect(start.topics.some(a => neighbour.topics.some(b => a.finding === b.finding))).toBe(false);
    expect(start.pair.some(a => neighbour.pair.some(b => a.id === b.id))).toBe(false);
    pairs.add(start.pair.map(x => x.id).sort().join('/'));
    neighbour = start;
    const reviews = [];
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
      const mark = r!;
      reviews.push(mark);
      if (mark.evidence) expect(mark.evidence.name).toBe(mark.values[mark.winner].name);
      else {
        expect(mark.against?.name).toBe(mark.values[otherPath(mark.winner)].name);
        noDirect.add(n);
      }
      const lead = mark.values[mark.winner].after - mark.values[otherPath(mark.winner)].after;
      positions[lead === 0 ? 'tied' : lead > 0 ? 'ahead' : 'behind']++;
      const expected = lead === 0 ? 'tie' : lead > 0 ? mark.winner : otherPath(mark.winner);
      expect(interviewCheck(mark)).toEqual({ kind: 'leader', answer: undefined });
      for (const pick of [0, 1, 'tie'] as const) {
        const answer = interviewCheck(mark, undefined, pick)?.answer;
        expect(answer?.winner).toBe(expected);
        expect(answer?.correct).toBe(pick === expected);
      }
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
    for (const [first, second] of [reviews, [...reviews].reverse()]) {
      const a = Math.abs(first.values[0].after - first.values[1].after);
      const b = Math.abs(second.values[0].after - second.values[1].after);
      const expected = a === b ? 'tie' : a > b ? 0 : 1;
      comparisons.add(expected);
      expect(interviewCheck(second, first)).toEqual({ kind: 'gap', answer: undefined });
      for (const choice of [0, 1, 'tie'] as const) {
        expect(interviewCheck(second, first, choice)?.answer).toEqual({
          choice, winner: expected, correct: choice === expected, left: a, right: b,
        });
      }
    }
    expect(facts.size).toBe(2);
    if (winners.size === 2) changed.add(start.portrait.key);
    else expect(gains.size).toBe(2);
  }
  const original = Array.from({ length: 16 }, (_, n) => interview(n, undefined, undefined, 'initial').portrait.key);
  for (const key of original) expect(changed.has(key)).toBe(true);
  expect(pairs.size).toBe(25);
  expect(changed.size).toBe(20);
  expect(seen.size - changed.size).toBe(10);
  expect(positions).toEqual({ ahead: 48, behind: 9, tied: 3 });
  expect(noDirect.size).toBe(4);
  expect(comparisons).toEqual(new Set([0, 1, 'tie']));
  expect(top).toEqual([15, 15]);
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

test('ограниченное отрицание касается только срока, а рост возможен за счёт довода против соперника', () => {
  const before = interview(7);
  expect(before.complaints.join(' ')).toContain('Насморк, нос заложен');
  const { review, reply } = interview(7, 0, 0);
  expect(reply?.question).toMatch(/Насморк и заложенность.*дольше десяти дней/);
  expect(reply?.answer).toMatch(/дольше десяти дней не было/);
  expect(review?.evidence).toBeUndefined();
  expect(review?.against?.name).toBe(before.pair[1].name);
  expect(review?.correct).toBe(true);
  expect(interviewCheck(review!, undefined, 0)?.answer?.winner).toBe(1);
});

test('при ничьей можно ответить поровну. При незачётной ветви нет задачи с выдуманным ключом', () => {
  const first = interview(12, 0, 1).review!;
  const second = interview(12, 1, 1).review!;
  expect(interviewCheck(second, undefined, 'tie')?.answer).toEqual({
    choice: 'tie', winner: 'tie', correct: true, left: 2, right: 2,
  });
  expect(interviewCheck(second, first, 0)?.answer?.correct).toBe(true);
  expect(interviewCheck({ ...second, correct: undefined }, first, 0)).toBeUndefined();
  expect(interviewCheck(first, { ...second, correct: undefined }, 'tie')).toBeUndefined();
  const a = interview(6, 0, 0).review!;
  const b = interview(6, 1, 1).review!;
  expect(interviewCheck(b, a, 'tie')?.answer).toEqual({
    choice: 'tie', winner: 'tie', correct: true, left: 8, right: 8,
  });
  expect([a.correct, b.correct]).toEqual([false, false]);
});
