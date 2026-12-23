// Объяснение уже выставленной оценки. Только после закрытия приёма, без изменения счёта.
// Стоимость считается за все сделанные обследования, включая ещё не пришедшие результаты.
import { db } from '@/content';
import { examCost } from '@/engine/med/policy';
import type { VisitView } from './caseView';

/** Те же границы, что и у scoreThrift. В тесте сверяем по обе стороны каждой из них. */
export function gradeLimits(reference: number) {
  const floor = Math.max(10, reference);
  return { a: floor * 1.25, b: floor * 2, c: floor * 3 };
}

export function expenses({ decision, done }: Pick<VisitView, 'decision' | 'done'>) {
  const grade = decision?.grades.find(g => g.key === 'thrift')?.grade;
  if (!decision || !grade || done.some(id => !db.exams[id])) return;
  const rows = done.map(id => ({
    id, name: db.exams[id].name.ru, cost: examCost(db, id), money: db.exams[id].cost,
  }));
  const total = rows.reduce((sum, y) => sum + y.cost, 0);
  const reference = decision.reference;
  const limits = gradeLimits(reference.cost);
  // Старый архив может помнить другой состав базы. Не объяснять историческую
  // оценку расчётом, если эти данные уже не согласуются.
  if (grade !== (total <= limits.a ? 'A' : total <= limits.b ? 'B' : total <= limits.c ? 'C' : 'D')) return;
  return { grade, rows: rows.sort((a, b) => b.cost - a.cost), total, reference, limits };
}
