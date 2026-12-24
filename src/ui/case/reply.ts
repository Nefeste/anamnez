// «Спросить» беседой (spec 2026-10-patient-card, 0.6.0): из ответа на вопрос — реплика пациента. Только данные: их
// проверяют тесты в Bun, где нет React Native.
import type { Line } from '@/state/caseView';

/** Сколько «нет» сказать сразу: остальное — числом, касание раскрывает (как «ещё N без особенностей» в «Известно»). */
export const NO_SAID = 3;

// Уточнения одной жалобы. Не теряем ни одного ответа, включая разные сроки кашля.
const duration = new Set(['sym.chronic_cough', 'sym.cough_long', 'sym.cough_3w']);
const pain = new Set([
  'sym.pain_migration', 'sym.dagger_pain', 'sym.fatty_food', 'sym.colicky_pain',
  'sym.pain_scapula', 'sym.back_radiation', 'sym.hunger_pain', 'hx.seasonal_pain',
  'sym.pain_with_stool', 'sym.rlq_pain', 'sym.ruq_pain', 'sym.llq_pain',
]);

const keyDetail = (f: string) => f === 'sym.dagger_pain' || f === 'sym.fatty_food';

export function sectionsOf(lines: readonly Line[], selected: readonly string[]) {
  const groups = { comparison: [] as Line[], found: [] as Line[], pain: [] as Line[], cough: [] as Line[], other: [] as Line[] };
  for (const l of lines) {
    if (selected.includes(l.f)) groups.comparison.push(l);
    else if (l.shown) groups.found.push(l);
    else if (pain.has(l.f)) groups.pain.push(l);
    else if (duration.has(l.f)) groups.cough.push(l);
    else groups.other.push(l);
  }
  groups.pain.sort((a, b) => Number(keyDetail(b.f)) - Number(keyDetail(a.f)));
  return groups;
}

/** Реплика. Все находки остаются в ленте. Из «нет» вперёд идут ключевые слова
 * из сравнения и уточнения самой жалобы. Длинные уточнения — в полном ответе. */
export function replyOf(lines: readonly Line[], open: boolean, selected: readonly string[] = []): { said: Line[]; more: number } {
  const yes = lines.filter(l => l.shown);
  const no = lines.filter(l => !l.shown);
  if (open) return { said: [...yes, ...no], more: 0 };
  // Приступы при нагрузке. Давность и ответ о боли в покое должны быть видны вместе
  // (часть 39г), даже если оба ответа в базе хранятся как отрицания.
  const attacks = lines.some(l => l.f === 'hx.angina_progressive');
  const limit = !attacks && yes.length >= 3 && no.length > NO_SAID ? 0 : NO_SAID;
  const onset = lines.some(l => l.f === 'sym.abrupt_onset');
  const coughing = no.filter(l => duration.has(l.f)).length;
  const rank = (l: Line) => {
    if (l.f === 'sym.abrupt_onset') return -1;
    if (selected[0] === l.f || (!attacks && yes.length >= 3 && selected.includes(l.f))) return 0;
    if (keyDetail(l.f) || (attacks && (l.f === 'sym.chest_pain_pressing' || l.f === 'hx.angina_progressive'))) return 1;
    return selected.includes(l.f) ? 2 : pain.has(l.f) ? 3 : 4;
  };
  const minimum = Math.max(onset ? 1 : 0, Math.min(selected.length, NO_SAID));
  const short = no.filter(l => (!onset && coughing < 2) || !duration.has(l.f) || selected.includes(l.f))
    .sort((a, b) => rank(a) - rank(b)).slice(0, Math.max(limit, minimum));
  const said = [...yes, ...short];
  return { said, more: lines.length - said.length };
}

/** Строки реплики — одной речью: точка между фразами, если своей нет. */
export function joinSaid(texts: readonly string[]): string[] {
  return texts.map((x, i) => (i === texts.length - 1 || /[.!?…]$/.test(x) ? x : `${x}.`));
}
