import type { VisitView } from '@/state/caseView';
import { matchesQuery } from '@/state/encyclopedia';

// Выбирают один диагноз. Условие попадает в первый подходящий раздел,
// даже если врач добавил его из подсказок и оно есть в общем списке.
export function diagnosisChoices(view: Pick<VisitView, 'differential' | 'hints' | 'diagnoses'>, query = '') {
  const search = query.trim();
  const seen = new Set<string>();
  const first = ({ id, name }: { id: string; name: string }) => {
    if (seen.has(id) || (search && !matchesQuery(search, name))) return false;
    seen.add(id);
    return true;
  };
  const row = view.differential.filter(first);
  const hints = view.hints.filter(first);
  const groups = view.diagnoses.map(g => ({ ...g, items: g.items.filter(first) })).filter(g => g.items.length);
  return { row, hints, groups };
}
