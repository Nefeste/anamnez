// Подсказки к уже полученному ответу. Доступа к полной карте пациента нет.
import { T } from '@/i18n';
import { examInfo, findingInfo, type Line, type VisitView } from '@/state/caseView';
import { matchesQuery } from '@/state/encyclopedia';

export function meaningOf(line: Line) {
  const term = findingInfo(line.f);
  const title = T.choices.measurement(term.title);
  return {
    verdict: line.shown ? T.choices.reportYes(title) : T.choices.reportNo(title),
    notes: term.text.map(T.choices.measurement),
  };
}

/** Стоимость и доступность из того же представления, что у ленты вопросов.
 * Ищем по открытым формулировкам, не по ещё неизвестным ответам. */
export function questionsFor(
  view: Pick<VisitView, 'minutes' | 'done' | 'unavailable'>,
  ids: readonly string[], query: string,
) {
  return ids.flatMap(id => {
    if (view.done.includes(id)) return [];
    const exam = examInfo(id);
    const title = T.spikes.talk.questions[id] ?? exam.name;
    if (query.trim() && !matchesQuery(query, `${title} ${exam.name}`)) return [];
    return [{ id, title, why: view.unavailable[id], min: view.minutes?.[id] ?? exam.minutes, cost: exam.cost }];
  });
}
