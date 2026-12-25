// Отдельные вопросы могут дать разные ответы. Сохраняем обе проверки в расчёте.
// На экране вместо двух взаимоисключающих утверждений — уточнение и оговорка.
import type { Observation } from '@/engine/med/types';

// В расспросе четыре независимых ответа об одном симптоме. Если назван
// большой срок, а меньший отрицается, ни один из этих двух ответов нельзя
// использовать как надёжный довод. Другие признаки и сам журнал сохраняем.

const cough = ['sym.cough', 'sym.cough_long', 'sym.cough_3w', 'sym.chronic_cough'] as const;
const rank = new Map<string, number>(cough.map((f, i) => [f, i]));

export function uncertainAnswers(answers: readonly Pick<Observation, 'f' | 'shown'>[]): ReadonlySet<string> | undefined {
  let earliestNo = cough.length as number;
  let latestYes = -1;
  for (const a of answers) {
    const i = rank.get(a.f);
    if (i === undefined) continue;
    if (a.shown) latestYes = Math.max(latestYes, i);
    else earliestNo = Math.min(earliestNo, i);
  }
  if (earliestNo >= latestYes) return;
  // Любой ответ между ними противоречит хотя бы одной из границ.
  return new Set(cough.slice(earliestNo, latestYes + 1));
}

/** Только личный приём. У врачей смены остаётся исходный журнал наблюдений. */
export function interviewFacts(rows: readonly Observation[]) {
  const uncertain = uncertainAnswers(rows);
  return uncertain ? rows.filter(o => !uncertain.has(o.f)) : rows;
}

// Идентификаторы взяты из формулировок content/findings и связей follows базы 88.
// Здесь нет связи симптомов с диагнозами. Частная находка перекрывает только
// более широкое отрицание. Например, «спина не болит» не может соседствовать
// с указанным местом боли в пояснице. Никакого нового ответа «есть» не добавляем.
export const BROAD_DENIALS = [
  ['sym.bloody_diarrhea', 'sym.diarrhea'],
  ['sym.bloody_diarrhea', 'sym.stool_blood'],
  ['sym.mucus_blood_stool', 'sym.stool_blood'],
  ['sym.melena', 'sym.stool_blood'],
  ['sym.hematemesis', 'sym.vomiting'],
  ['hx.vomiting_before_blood', 'sym.vomiting'],
  ['hx.vomiting_before_blood', 'sym.hematemesis'],
  ['sym.constipation_long', 'sym.constipation'],
  ['sym.rlq_pain', 'sym.abdominal_pain'],
  ['sym.ruq_pain', 'sym.abdominal_pain'],
  ['sym.llq_pain', 'sym.abdominal_pain'],
  ['sym.suprapubic_pain', 'sym.abdominal_pain'],
  ['sym.epigastric_pain', 'sym.abdominal_pain'],
  ['sym.back_radiation', 'sym.abdominal_pain'],
  ['sym.dagger_pain', 'sym.abdominal_pain'],
  ['sym.pain_with_stool', 'sym.abdominal_pain'],
  ['sym.flank_pain', 'sym.back_pain'],
  ['sym.thunderclap', 'sym.headache'],
  ['sym.headache_severe', 'sym.headache'],
  ['sym.headache_unilateral', 'sym.headache'],
  ['sym.headache_pressing', 'sym.headache'],
  ['sym.dyspnea_sudden', 'sym.dyspnea'],
  ['sym.orthopnea', 'sym.dyspnea'],
  ['sym.hemoptysis', 'sym.cough'],
  ['sym.fatigue_evening', 'sym.fatigue'],
  ['sym.seizure_ongoing', 'sym.seizure'],
  ['sym.nasal_long', 'sym.rhinorrhea'],
  ['sym.nasal_long', 'sym.nasal_congestion'],
  ['sym.chest_pain_rest_long', 'sym.chest_pain_pressing'],
] as const;

const covers = new Map<string, string[]>();
for (const [detail, general] of BROAD_DENIALS) {
  const ids = covers.get(detail);
  if (ids) ids.push(general);
  else covers.set(detail, [general]);
}

type Reply = Pick<Observation, 'f' | 'shown'>;

// Уточнение об условиях приступа и прямой ответ о нагрузке остаются
// двумя видимыми строками. В отличие от общего отрицания их не прячем.
export function exertionDetail(f: string) {
  return f === 'hx.angina_progressive' || f === 'hx.angina_low_threshold';
}

export function interviewEvidence(answers: readonly Reply[]) {
  const uncertain = uncertainAnswers(answers);
  const denials = new Set(answers.filter(o => !o.shown && !uncertain?.has(o.f)).map(o => o.f));
  const disputed = new Set<string>();
  const general = 'sym.chest_pain_exertion';
  if (denials.has(general) && !answers.some(a => a.shown && a.f === general)) {
    for (const a of answers) {
      if (!a.shown || !exertionDetail(a.f)) continue;
      disputed.add(a.f);
      disputed.add(general);
    }
  }
  const conflicts = new Map<string, Set<string>>();
  const described = new Set<string>();
  for (const a of answers) {
    if (!a.shown || uncertain?.has(a.f)) continue;
    for (const id of covers.get(a.f) ?? []) {
      described.add(id);
      if (!denials.has(id)) continue;
      const detail = conflicts.get(id) ?? new Set<string>();
      detail.add(a.f);
      conflicts.set(id, detail);
    }
  }
  const keep = (o: Reply) => !uncertain?.has(o.f) && (o.shown || !described.has(o.f));
  const qualifications = (rows: readonly Reply[]) => [...conflicts.entries()]
    .filter(([general, details]) => rows.some(o => o.shown ? details.has(o.f) : o.f === general))
    .map(([f]) => f).sort();
  return { uncertain, keep, conflicts, qualifications, disputed };
}
