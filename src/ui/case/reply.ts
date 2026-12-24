// «Спросить» беседой (spec 2026-10-patient-card, 0.6.0): из ответа на вопрос — реплика пациента. Только данные: их
// проверяют тесты в Bun, где нет React Native.
import type { Line } from '@/state/caseView';

/** Обычный предел для дополнений. Прямые вопросы и явно выбранная тема сохраняются. */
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

// Ключи соответствуют словам вопросов в T.spikes.talk.questions и полям
// расспросов базы. Их порядок не меняет данные и вес доводов. Названные в
// вопросе уточнения нужны, даже если по другим пунктам много находок.
export const subjects: Record<string, readonly string[]> = {
  'exam.ask_abdomen': ['sym.abdominal_pain', 'sym.fatty_food', 'sym.dagger_pain'],
  'exam.ask_allergies': ['hx.allergy_penicillin', 'hx.allergy_nsaid', 'hx.atopy'],
  'exam.ask_back': ['sym.back_pain', 'sym.pain_movement', 'sym.sciatica'],
  'exam.ask_chest_pain': ['sym.chest_pain_pressing', 'hx.angina_progressive', 'sym.chest_pain_exertion'],
  'exam.ask_chronic': ['hx.copd', 'hx.asthma', 'hx.hypertension'],
  'exam.ask_complaints': ['sym.cough', 'sym.rhinorrhea', 'sym.fever_hx'],
  'exam.ask_contacts': ['hx.sick_contact', 'hx.travel', 'hx.tb_contact'],
  'exam.ask_family': ['hx.family_cad', 'hx.family_crc'],
  'exam.ask_food': ['hx.home_canned', 'sym.swallow_trouble', 'sym.diplopia'],
  'exam.ask_general': ['sym.thirst', 'sym.weight_loss', 'sym.weight_gain'],
  'exam.ask_head_injury': ['sym.loss_of_consciousness', 'sym.amnesia', 'sym.vomiting'],
  'exam.ask_headache': ['sym.headache_severe', 'sym.headache_unilateral', 'sym.headache_pressing'],
  'exam.ask_hepatitis': ['sym.yellow_skin', 'sym.dark_urine', 'hx.parenteral_risk'],
  'exam.ask_injury': ['sym.immediate_dysfunction', 'sym.head_injury', 'sym.leg_pain'],
  'exam.ask_leg': ['sym.leg_pain', 'hx.prior_dvt', 'sym.leg_numb'],
  'exam.ask_lifestyle': ['hx.smoking', 'hx.alcohol'],
  'exam.ask_lysis': ['hx.recent_bleed_surgery', 'hx.bleeding_tendency', 'hx.anticoagulants'],
  'exam.ask_meds': ['hx.nsaid_use', 'hx.anticoagulants', 'hx.insulin'],
  'exam.ask_nose': ['sym.nasal_congestion', 'sym.facial_pain', 'sym.purulent_nasal'],
  'exam.ask_onset': ['sym.abrupt_onset', 'hx.onset_hours'],
  'exam.ask_pregnancy': ['hx.heavy_periods', 'hx.pregnancy'],
  'exam.ask_reaction': ['hx.trigger_drug', 'hx.trigger_food', 'hx.trigger_sting'],
  'exam.ask_seizure': ['sym.seizure', 'sym.seizure_ongoing', 'hx.first_seizure'],
  'exam.ask_stroke': ['hx.onset_hours', 'sym.speech_trouble', 'sym.face_droop', 'sym.weakness_one_side'],
  'exam.ask_tetanus': ['hx.tetanus_records', 'hx.tetanus_recent'],
  'exam.ask_tia': ['sym.transient_weakness', 'sym.transient_speech', 'hx.tia_short', 'hx.tia_mid', 'hx.tia_long'],
  'exam.ask_tick': ['sym.tick_bite', 'hx.tbe_vaccinated', 'hx.tick_bite_recent'],
  'exam.ask_urinary': ['sym.dysuria', 'sym.frequency', 'sym.hematuria'],
  'exam.ask_witnesses': ['sym.found_unconscious', 'sym.co_home', 'sym.smoke_inhaled'],
};

// В общем вопросе врач не называл ни конкретную болезнь, ни место травмы.
// В этом случае находки важнее примеров отрицательных ответов.
const broad = new Set(['exam.ask_chronic', 'exam.ask_meds', 'exam.ask_injury', 'exam.ask_headache', 'exam.ask_head_injury',
  'exam.ask_witnesses', 'exam.ask_seizure', 'exam.ask_tia', 'exam.ask_abdomen', 'exam.ask_reaction']);

function bySubject(lines: readonly Line[]) {
  const exam = lines[0]?.exam;
  const points = subjects[exam] ?? [];
  const matched = points.flatMap(f => lines.find(l => l.f === f) ?? []);
  if (exam === 'exam.ask_chest_pain') {
    const detail = lines.filter(l => l.shown && (l.f === 'hx.angina_progressive' || l.f === 'hx.angina_low_threshold'));
    const exertion = matched.find(l => l.f === 'sym.chest_pain_exertion');
    if (detail.length && exertion && !exertion.shown) {
      return [...detail, exertion, ...matched.filter(l => l !== exertion && !detail.includes(l))];
    }
  }
  return matched.sort((a, b) => Number(b.shown) - Number(a.shown));
}

export function directAnswers(lines: readonly Line[]) {
  const exam = lines[0]?.exam;
  return exam === 'exam.ask_onset' || broad.has(exam) ? [] : bySubject(lines);
}

/** Все находки и краткие ответы на сам вопрос. При сравнении сохраняем и
 * отдельно названный признак, даже если он не попал в первую тройку доводов. */
export function replyOf(lines: readonly Line[], open: boolean, selected: readonly string[] = [], focus?: string): { said: Line[]; more: number } {
  const yes = lines.filter(l => l.shown);
  const no = lines.filter(l => !l.shown);
  if (open) return { said: [...yes, ...no], more: 0 };
  const exam = lines[0]?.exam;
  const direct = bySubject(lines);
  const about = direct.filter(l => !l.shown);
  const denials = no.filter(l => selected.includes(l.f));
  const brief = broad.has(exam);
  const dense = yes.length >= 3 && no.length > NO_SAID;
  const start = exam === 'exam.ask_onset';
  const skipCough = start || no.filter(l => duration.has(l.f)).length >= 2;
  const rest = no.filter(l => !skipCough || !duration.has(l.f));
  // Давность и боль в покое должны остаться рядом с доводом из сравнения.
  const withAttacks = exam === 'exam.ask_chest_pain' && lines.some(l => l.f === 'hx.angina_progressive');
  const front = withAttacks ? [...about.slice(0, 2), ...denials, ...about]
    : brief ? [...denials.filter(l => l.f === selected[0]), ...about, ...denials] : [...about, ...denials];
  const cap = dense && !withAttacks ? Math.max(brief ? 0 : about.length, denials.length)
    : Math.max(NO_SAID, brief ? 0 : about.length);
  const short = [...new Set([...front, ...rest])].slice(0, cap);
  const subject = focus && no.find(l => l.f === focus);
  if (subject && !short.includes(subject)) short.push(subject);
  const first = brief ? [] : direct.filter(l => l.shown || short.includes(l));
  const said = [...new Set([...first, ...yes, ...short])];
  return { said, more: lines.length - said.length };
}

// Один абзац на соседние фразы с одинаковым акцентом, порядок реплики сохраняется.
export function paragraphs(said: Line[]) {
  const groups: Line[][] = [];
  for (const line of said) {
    const last = groups.at(-1);
    if (last && last[0].shown === line.shown) last.push(line);
    else groups.push([line]);
  }
  return groups;
}

/** Строки реплики — одной речью: точка между фразами, если своей нет. */
export function joinSaid(texts: readonly string[]): string[] {
  return texts.map((x, i) => (i === texts.length - 1 || /[.!?…]$/.test(x) ? x : `${x}.`));
}
