// «Спросить» беседой (spec 2026-10-patient-card, 0.6.0): из ответа на вопрос — реплика пациента. Только данные: их
// проверяют тесты в Bun, где нет React Native.
import { exertionDetail } from '@/state/answerScope';
import type { Line } from '@/state/caseView';

/** Обычный предел для дополнений. Прямые вопросы сохраняются. */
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
  'exam.ask_abdomen': ['sym.diarrhea', 'sym.abdominal_pain', 'sym.fatty_food', 'sym.dagger_pain', 'sym.anorexia'],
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
    const detail = lines.filter(l => l.shown && exertionDetail(l.f));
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

/** Краткая реплика зависит только от открытых строк. Версии врача меняются,
 * поэтому выделенный для сравнения довод показываем после реплики отдельно. */
export function replyOf(lines: readonly Line[], open: boolean): { said: Line[]; more: number } {
  const yes = lines.filter(l => l.shown);
  const no = lines.filter(l => !l.shown);
  if (open) return { said: [...yes, ...no], more: 0 };
  const exam = lines[0]?.exam;
  const direct = bySubject(lines);
  const about = direct.filter(l => !l.shown);
  const brief = broad.has(exam);
  const dense = yes.length >= 3 && no.length > NO_SAID;
  const skipCough = exam === 'exam.ask_onset' || no.filter(l => duration.has(l.f)).length >= 2;
  const rest = no.filter(l => !skipCough || !duration.has(l.f));
  const withAttacks = exam === 'exam.ask_chest_pain' && lines.some(l => l.f === 'hx.angina_progressive');
  // Когда боль уже была жалобой, вопрос уточняет её характер, стул и аппетит.
  // Сохраняем обе особенности боли, даже если нужно четвёртое уточнение.
  const details = exam === 'exam.ask_abdomen' && !lines.some(l => l.f === 'sym.abdominal_pain');
  const required = brief && !details ? 0 : about.length;
  const cap = dense && !withAttacks ? required : Math.max(NO_SAID, required);
  const short = [...new Set([...about, ...rest])].slice(0, cap);
  const first = brief ? [] : direct.filter(l => l.shown || short.includes(l));
  const said = [...new Set([...first, ...yes, ...short])];
  return { said, more: lines.length - said.length };
}

export function comparisonReply(lines: readonly Line[], finding?: string) {
  const { said, more } = replyOf(lines, false);
  const extra = finding ? lines.find(l => l.f === finding && !said.includes(l)) : undefined;
  return { said, more, extra };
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

// В кратком ответе и при раскрытии оставляем одну и ту же первую часть.
// Уточнения группируем по формулировкам вопросов, без сведений о диагнозе.
const categories = {
  pain: ['sym.abdominal_pain', 'sym.epigastric_pain', 'sym.perianal_pain', 'sym.groin_bulge', ...[...pain].filter(f => f !== 'sym.fatty_food' && f !== 'sym.hunger_pain' && f !== 'sym.pain_with_stool')],
  food: ['sym.fatty_food', 'sym.anorexia', 'sym.early_satiety', 'sym.hunger_pain', 'sym.hunger', 'sym.appetite_high',
    'sym.heartburn', 'sym.regurgitation', 'sym.thirst', 'sym.weight_gain', 'sym.weight_loss'],
  stomach: ['sym.nausea', 'sym.vomiting', 'sym.hematemesis', 'hx.vomiting_before_blood', 'sym.abdomen_enlarged', 'sym.bloating'],
  stool: ['sym.diarrhea', 'sym.bloody_diarrhea', 'sym.green_stool', 'sym.tenesmus', 'sym.melena', 'sym.mucus_blood_stool',
    'sym.no_stool_gas', 'sym.stool_blood', 'sym.constipation_long', 'sym.constipation', 'sym.pain_with_stool'],
  heart: ['sym.palpitations', 'sym.syncope', 'sym.high_bp_readings', 'sym.bp_surge', 'sym.dizziness', 'sym.headache',
    'sym.vision_loss', 'sym.vision_blurred'],
  breath: ['sym.cough', 'sym.dyspnea', 'sym.dyspnea_sudden', 'sym.hemoptysis', 'sym.orthopnea', 'sym.purulent_sputum',
    'sym.wheezing', 'sym.chest_tightness', 'sym.pleuritic_pain', 'sym.smoke_inhaled', 'sym.rhinorrhea', 'sym.sore_throat'],
  body: ['sym.perioral_paresthesia', 'sym.neck_weakness', 'sym.hand_spasm', 'sym.tremor', 'sym.myalgia', 'sym.leg_cramps',
    'sym.fatigue', 'sym.fatigue_evening'],
  temperature: ['sym.night_sweats', 'sym.sweating', 'sym.heat_intolerance', 'sym.cold_intolerance', 'sym.fever_hx', 'sym.chills'],
  sleep: ['sym.confusion', 'sym.strange_behavior', 'sym.anxiety', 'sym.insomnia', 'sym.daytime_sleepiness', 'sym.night_symptoms',
    'sym.hallucinations'],
  injury: ['sym.wrist_pain', 'sym.ankle_pain', 'sym.foot_pain', 'sym.hip_pain', 'sym.shoulder_pain', 'sym.knee_pain',
    'sym.knee_instability', 'hx.knee_blow', 'hx.knee_twist', 'sym.leg_pain'],
  history: ['hx.abdominal_surgery', 'hx.gallstones', 'hx.ulcer', 'hx.hernia', 'hx.uc', 'hx.cirrhosis', 'hx.kidney_stones'],
  conditions: ['hx.stroke_tia', 'hx.hypertension', 'hx.vascular', 'hx.atrial_fibrillation', 'hx.heart_failure', 'hx.copd', 'hx.asthma'],
};

type Topic = keyof typeof categories | 'other';
const topics = new Map<string, Topic>();
for (const name of Object.keys(categories) as (keyof typeof categories)[]) {
  for (const k of categories[name]) topics.set(k, name);
}

export function byTopic(lines: readonly Line[]) {
  const parts = new Map<Topic, Line[]>();
  for (const line of lines) {
    const name = topics.get(line.f) ?? 'other';
    const set = parts.get(name);
    if (set) set.push(line);
    else parts.set(name, [line]);
  }
  return [...parts].map(([name, rows]) => ({ name, rows }))
    .sort((a, b) => Number(a.name === 'other') - Number(b.name === 'other'));
}

export function historyReply(lines: readonly Line[]) {
  const { said } = replyOf(lines, false);
  const additional = lines.filter(l => !said.includes(l));
  const groups = additional.length > 6 ? byTopic(additional) : [];
  return { said, additional, groups };
}
