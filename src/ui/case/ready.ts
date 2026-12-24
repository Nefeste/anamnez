// Не угадываем обследование из части строки. Совпасть должны вся подпись,
// пациент и текущий шаг. У повторного забора в названии указан срок.
import { T } from '@/i18n';
import type { ResultGroup, VisitView } from '@/state/caseView';

export function readyLinks(view: Pick<VisitView, 'groups' | 'meanwhile'>) {
  if (!view.meanwhile.length) return [];
  const rows = new Map<string, ResultGroup | undefined>();
  for (const group of view.groups) {
    if (!group.fresh || group.card) continue;
    const label = T.spikes.patient.ready(group.name);
    rows.set(label, rows.has(label) ? undefined : group);
  }
  return view.meanwhile.map(text => rows.get(text));
}
