import { expect, test } from 'bun:test';
import { db } from '../../src/content';
import { examCost } from '../../src/engine/med/policy';
import { scoreThrift, type ScoreBase } from '../../src/engine/med/score';
import { createVisit } from '../../src/state/visit';
import { expenses, gradeLimits } from '../../src/state/expenses';

test('граница каждой буквы совпадает с оценкой движка, в том числе когда врач сразу решил', () => {
  const b: ScoreBase = {
    verdict: 'correct', accuracy: 'A', defensibility: 'A', treatment: 'A', setting: 'A', safety: 'A', lenient: false, notes: [],
  };
  for (const price of [0, 7, 10, 32, 60.25, 172.5]) {
    const { a, b: maxB, c } = gradeLimits(price);
    for (const [edge, here, then] of [[a, 'A', 'B'], [maxB, 'B', 'C'], [c, 'C', 'D']] as const) {
      expect(scoreThrift(b, edge, price).thrift).toBe(here);
      expect(scoreThrift(b, edge + 0.01, price).thrift).toBe(then);
    }
  }
});

test('бесплатный вопрос и снимок без заключения тоже стоят баллов. Тот же пациент без обследований', () => {
  const make = (exams: string[]) => {
    const visit = createVisit(2333);
    const choice = visit.view().hints[0].id;
    for (const id of exams) visit.act(id);
    expect(expenses(visit.view())).toBeUndefined();
    visit.chooseDiagnosis(choice);
    visit.finish();
    return visit.view();
  };
  const none = make([]);
  const full = make(['exam.ask_complaints', 'exam.xray_chest']);
  expect(full.done.length).toBe(2);
  expect(expenses(none)?.total).toBe(0);
  expect(expenses(full)?.total).toBe(full.done.reduce((s, id) => s + examCost(db, id), 0));
  expect(expenses(full)?.reference).toEqual(expenses(none)?.reference);
  expect(expenses(full)?.rows.map(r => r.money)).toEqual([full.money, 0]);
  expect(expenses(full)?.rows[1].cost).toBeGreaterThan(0);
  expect(expenses(full)?.grade).toBe(full.decision!.grades.find(g => g.key === 'thrift')!.grade);
  const old = { ...full.decision!, grades: [{ key: 'thrift', label: '', grade: 'D' as const, notes: [] }], reference: { cost: 10000, minutes: 0, money: 0 } };
  expect(expenses({ done: full.done, decision: old })).toBeUndefined();
  expect(expenses({ done: ['exam.missing'], decision: full.decision })).toBeUndefined();
}, 30000);
