// «Вид» приёма одного пациента — то, что знает врач (`02-architecture.md` §7): жалобы,
// пришедшие результаты, назначенное, подсказки, черновик решения, итог и разбор закрытого
// случая. Общий для прототипа П4 (visit.ts) и смены (session.ts): экраны карты пациента
// работают с любым из них. Правда здесь появляется только в разборе закрытого случая.
import { db } from '@/content';
import type { Aim } from './replay';
import { type BodySystem, type Condition, type Id, membersOf, type Rule, type Setting, SYSTEMS, type Tactics, type TacticsByParam } from '@/content/types';
import { fnv1a } from '@/engine/core/hash';
import { exertionDetail, interviewEvidence, interviewFacts, uncertainAnswers } from './answerScope';
import type { MeasurementChange } from './measurementChanges';
import type { Outcome } from '@/engine/med/course';
import { complaintObservations, examFits, expectedFindings, falseRate } from '@/engine/med/exams';
import type { CaseHardness } from '@/engine/med/difficulty';
import { evidenceFor, examsFor } from '@/engine/med/differential';
import { type Belief, contextOf, findingProbability, type InferContext, knownFacts, posterior, type Prior } from '@/engine/med/infer';
import { jobName } from '@/engine/med/jobs';
import { bedsideLack, type PlanEval, STAYS } from '@/engine/med/plan';
import type { ReviewData } from '@/engine/med/review';
import { type CaseScore, type Grade, type ScoreNote, worstGrade } from '@/engine/med/score';
import { ageBand, checkRule, knownOf, rulesFor } from '@/engine/med/rules';
import { complaintText, observationText } from '@/engine/med/text';
import type { Observation, Patient } from '@/engine/med/types';
import type { TargetResult } from '@/engine/shift/targets';
import type { Challenge } from '@/engine/shift/challenges';
import type { Difficulty } from '@/engine/shift/types';
import type { EcgFindings, Wall } from '@/render/ecg/model';
import type { StaffPortrait } from '@/render/look';
import type { ChestCtFindings } from '@/render/ct/chestGeometry';
import type { HeadFindings } from '@/render/ct/geometry';
import type { EgdFindings } from '@/render/egd/geometry';
import type { DiscLevel, SpineFindings } from '@/render/mri/spineGeometry';
import type { BoneFindings, BoneFracture } from '@/render/xray/boneGeometry';
import { fracturedRibs, type XrayFindings } from '@/render/xray/chestGeometry';
import { type AbdomenMarkKey, abdomenMarks, boneMarks, type ChestMarkKey, chestMarks, type MarkArea } from '@/render/xray/marks';
import { T } from '@/i18n';
import { lowerFirst } from '@/i18n/case';

export const DEPARTMENT = 'dept.therapy';

export interface Line {
  f: Id;
  text: string;
  shown: boolean;
  exam: Id | 'complaint';
  /** Видимая реплика расходится с другой фразой пациента. Точность до разбора неизвестна. */
  conflictingReply?: true;
  /** задача «Найдите на снимке» (spec 2026-11-xray-marks): игрок сам показал эту находку на снимке */
  self?: true;
}

/**
 * Картинка результата — то, что показал снимок или лента, а не правда: ложный результат
 * нарисован так же, как настоящий. Рисует её src/render (ADR 0013).
 */
export type ResultImage =
  /**
   * обзорный снимок груди: инфильтрат, эмфизема; с травмой груди (часть 32в) — воздух и кровь в
   * плевральной полости, переломы рёбер; с частью 43а — расширенное верхнее средостение; с частью 43в — застой
   * или отёк лёгких и большая тень сердца
   */
  | {
    kind: 'xray'; infiltrate?: 'right' | 'left' | 'both'; hyperinflation: boolean;
    pneumothorax?: XrayFindings['pneumothorax']; effusion?: XrayFindings['effusion']; ribFractures?: XrayFindings['ribFractures'];
    wideMediastinum?: boolean; congestion?: 'congestion' | 'edema'; cardiomegaly?: boolean;
    /** туберкулёз (часть 110): очаги и инфильтрация в верхних отделах, полость распада */
    tb?: XrayFindings['tb']; seed: number;
  }
  /** лента в двенадцати отведениях (spec 2026-10-chapter-3, часть 36): ритм, частота и находки, которые показало обследование */
  | { kind: 'ecg'; seed: number; ecg: EcgFindings }
  /**
   * УЗИ брюшной полости: правая подвздошная область, `appendix` — виден воспалённый отросток (часть
   * 29); или желчный пузырь — `stones` камней, `wall` — утолщённая стенка (часть 30); или левая
   * подвздошная область — `diverticulum`, воспалённый дивертикул (часть 30д); УЗИ почек — почка,
   * `pelvis` — расширенная лоханка (часть 30г), `edema` — отёк паренхимы (часть 52б); УЗИ вен ноги
   * (часть 33а) — `deep`: тромб в глубокой вене, `superficial` — в подкожной, `tear` — гематома
   * надрыва мышцы; УЗИ артерий ноги (часть 33б) — `arterial`: артерия закрыта тромбом или эмболом
   */
  | {
    kind: 'us'; view: 'appendix' | 'gallbladder' | 'kidney' | 'colon' | 'vein'; appendix?: number; stones?: number; wall?: number; pelvis?: number; edema?: number;
    diverticulum?: number; deep?: number; superficial?: number; tear?: number; arterial?: number; seed: number;
  }
  /** обзорный снимок живота стоя (часть 30б): серп свободного газа под куполом, раздутые петли с уровнями */
  | { kind: 'abdomen'; freeGas: boolean; levels: boolean; seed: number }
  /** снимок костей (часть 32): запястье или голеностоп в двух проекциях — линия перелома и смещение, что нашёл рентгенолог */
  | ({ kind: 'bone'; seed: number } & BoneFindings)
  /**
   * срез головы на КТ (spec 2026-10-chapter-3, часть 40): кровь внутри черепа — светлое пятно, если её показала КТ; с
   * частью 50б (spec 2026-10-chapter-4) — и на МРТ (`mode`), там же свежий очаг ишемии и очаг в височной доле
   */
  | { kind: 'head'; seed: number; findings: HeadFindings; mode?: 'mri' }
  /** срез груди на КТ-ангиографии (часть 43а): расслоение аорты — тип A или B, если его показала КТ */
  | { kind: 'chestCt'; seed: number; findings: ChestCtFindings }
  /**
   * ЭГДС (spec 2026-10-chapter-4, часть 53а-2): поле зрения эндоскопа — язва и что в её дне, разрыв кардии, кровь без
   * видимого источника; ничего — обычная слизистая желудка
   */
  | { kind: 'egd'; seed: number; findings: EgdFindings }
  /**
   * МРТ поясничного отдела (spec 2026-10-chapter-4, часть 58б): грыжа диска у корешка или перекрытый канал; переполненный
   * мочевой пузырь у того, кто не может помочиться; ничего — обычный срез
   */
  | { kind: 'spine'; seed: number; findings: SpineFindings };

/** Результаты одного обследования. `fresh` — пришли за последнее действие игрока. */
export interface ResultGroup {
  key: string;
  exam: Id;
  name: string;
  at: string;
  fresh: boolean;
  lines: Line[];
  /** Несовместимые ответы в расспросе не образуют ни находку, ни отрицание. */
  unclear?: string;
  /** Спорные слова из расспроса. В смене их учитывают, в личном приёме исключают. Не входят в lines или results. */
  conflict?: Line[];
  countedConflict?: true;
  /** Сопоставление общего и частного вопросов. Только по уже полученным репликам. */
  paired?: { general: Line; details: Line[] }[];
  /** Видимые изменения при получении числового результата. Только приём дня. */
  changes?: MeasurementChange[];
  /** Лидер подсказок на том шаге. Может отличаться от версии с наибольшим изменением. */
  leaderAtResult?: { id: Id; name: string; estimate: ModelEstimate; tied: number };
  image?: ResultImage;
  /** где на снимке то, что нашёл рентгенолог (spec 2026-11-xray-marks): у рентгена груди, живота и костей */
  marks?: ImageMark[];
  /** из карты (часть 91, «Нелюдимый врач»): ответы без расспроса — в беседе их нет */
  card?: true;
}

/** Обведённая находка на снимке (spec 2026-11-xray-marks): строка результата, короткая подпись и где она на кадре. */
export interface ImageMark {
  f: Id;
  label: string;
  area: MarkArea;
}

/** Попытка задачи «Найдите на снимке»: какая находка и попал ли игрок. Одна на находку. */
export interface Look {
  f: Id;
  hit: boolean;
}

/** Справка о термине для «Что это?»: только знания из базы, не правда о пациенте. `id` — статья энциклопедии. */
export interface TermInfo {
  id?: Id;
  title: string;
  text: string[];
  list?: { label: string; items: string[] };
}

/** Краткий итог прошлой попытки. Показывать только после следующего решения. */
export interface CareSummary {
  plan: readonly string[];
  setting: string;
  outcome: string;
}

/** Тот же целый процент в подсказке и разборе. Отличаем малую долю от нулевой. */
export function displayedConfidence(value: number) {
  return { confidence: Math.floor(value * 100), ...(value > 0 && value < 0.01 ? { underOne: true as const } : {}) };
}

export type ModelEstimate = ReturnType<typeof displayedConfidence>;

export interface AttemptSummary {
  minutes: number;
  money: number;
  confidence: number;
  underOne?: true;
  overall: Grade;
  support: Grade;
  treatment: Grade;
  safety: Grade;
  verdict: Decision['verdict'];
}

export interface Decision {
  diagnosis: Id;
  verdict: 'correct' | 'partly' | 'wrong';
  /** настоящая болезнь — для ссылки в энциклопедию из разбора */
  truth: Id;
  truthName: string;
  /** уверенность идеального врача в поставленном диагнозе, 0–10 */
  outOf10: number;
  pearls: string[];
  causes: { finding: string; cause: string }[];
  /** Только для закрытого приёма. Привязка к записи, чтобы не переносить исправление на другой ответ. */
  disputed?: { key: string; f: Id; shown: boolean }[];
  /** что было дальше: исход за неделю или перевод */
  outcome: string;
  /** Только когда уже известен домашний исход. Оценка плана и результат наблюдения — разные вещи. */
  courseNote?: string;
  grades: { key: string; label: string; grade: Grade; notes: string[] }[];
  /** Порог буквы проверяется до округления шкалы до десятых. */
  confidence: number;
  referenceSolved: boolean;
  fullScoring?: true;
  lenient?: true;
  overall: Grade;
  notes: string[];
  /** сроки по рекомендации (часть 37): оценка — худшая из сроков, она входит в «Итог»; строки — по каждому */
  targets?: { grade: Grade; lines: string[] };
  plan: { name: string; role: string }[];
  settingName: string;
  rational: string;
  referencePath?: { exams: string[]; diagnosis: string };
  reference: { minutes: number; money: number; cost: number };
  missedCause: boolean;
  /** трудность случая (часть 92): ряд у двери и хватило ли разумному врачу расспроса и осмотра */
  hardness: string;
  idle: string[];
  timeline: { label: string; truth: number; chosen: number; exam?: Id; chosenPct?: number; truthPct?: number; chosenSmall?: true; truthSmall?: true }[];
}

/** Вариант «где лечить» на экране решения: своя палата — со свободными койками (spec 2026-09-chapter-2, часть 26). */
export interface SettingOption {
  key: Setting;
  title: string;
  hint?: string;
  disabled?: boolean;
}

/** Срок по рекомендации на приёме (часть 37): строка и сделано ли уже. */
export interface CaseTarget {
  text: string;
  done: boolean;
}

/** Решение до «Завершить приём»: можно менять и дальше обследовать. */
export interface Draft {
  diagnosis?: Id;
  treatments: Id[];
  setting: Setting;
  /** дифференциальный ряд игрока (spec 2026-10-differential) — по порядку добавления */
  hypotheses?: Id[];
}

/** Кнопка первой меры (spec 2026-10-first-measures, часть 95): назначение и имя; дать, медсестра делает или дано. */
export interface MeasureButton {
  tx: Id;
  name: string;
  state: 'give' | 'doing' | 'done';
  note: string;
}

/**
 * Первые меры лежащего в смотровой (часть 95): монитор (без монитора цифры называет медсестра), кнопки мер, а «Практиканту» и
 * «Студенту» — что сделать сразу по листу передачи; `code` — «Код синий»: мер больше не назначить.
 */
export interface FirstMeasuresView {
  title: string;
  lines: { text: string; worse?: true }[];
  buttons: MeasureButton[];
  hints?: string[];
  code?: true;
}

export interface VisitView {
  version: number;
  title: string;
  /** кем работает (spec 2026-10-occupation, 0.5.10): «Строитель», «Пенсионерка»; нет — пациент из старого сохранения */
  job?: string;
  /** для портрета: пол и возраст видны врачу, ключ портрета — не зерно генерации */
  /** кто пациент; жалобы — кому какой расспрос (часть 32г: о травме головы — при травме головы) */
  portrait: { key: number; sex: 'm' | 'f'; age: number; complaints: Id[] };
  clock: string;
  clockMinutes: number;
  minutesSpent: number;
  money: number;
  complaints: Line[];
  /** все результаты по порядку прихода */
  results: Line[];
  /** те же результаты по обследованиям, новые сверху */
  groups: ResultGroup[];
  /** сколько результатов пришло за последнее действие */
  freshCount: number;
  /** игрок на этом приёме уже что-то сделал: карта открывается «Картой», а не «Спросить» (0.6.0) */
  acted: boolean;
  pending: { exam: Id; name: string; at: string }[];
  /** ушёл на обследование в другой кабинет (0.5.12): строка — когда вернётся */
  away?: string;
  /** приём закрывается (0.5.13): разбор ещё считается — экран итога ждёт его */
  finishing?: true;
  meanwhile: string[];
  /** смена: за это время пришёл срочный пациент — звук «срочно», а не «готово» */
  urgent?: boolean;
  /** смена: за это время у больного в смотровой остановилось сердце — тревога монитора (FR-AV-1) */
  alarm?: boolean;
  done: Id[];
  /** обследования, которых в этой больнице не сделать, — и почему */
  unavailable: Record<Id, string>;
  /** где лечить: варианты этой больницы */
  settings: SettingOption[];
  /** `word` — у «Ординатора» вместо числа (spec 2026-10-resident) */
  hints: { id: Id; name: string; outOf10: number; word?: string; estimate?: ModelEstimate }[];
  /** В приёме дня — уверенность по открытым записям только для сделанного выбора. */
  draftEstimate?: ModelEstimate;
  /** Для сопоставления уже полученных ответов. У врача без подсказок этого поля нет. */
  interviewContext?: Pick<InferContext, 'season' | 'job'>;
  /** дифференциальный ряд игрока (FR-DX-7, spec 2026-10-differential): гипотезы с доводами — по порядку добавления */
  differential: HypothesisView[];
  /** Доводы на момент завершения, независимо от того, добавляли ли диагноз в ряд. */
  reviewHypothesis?: HypothesisView;
  /** Тот же набор видимых наблюдений, но относительно верной версии, только после ошибки. */
  correctHypothesis?: HypothesisView;
  /** «Студенту» — правила решения к жалобе (часть 32): что говорят по уже проверенному */
  rules: { id: Id; name: string; text: string }[];
  /** из чего выбирают диагноз — болезни отделений этой больницы по системам органов */
  diagnoses: DiagnosisGroup[];
  /**
   * всё лечение базы по алфавиту; warning — противопоказание, о котором врач уже знает; disabled —
   * здесь не назначить (часть 39а: тромболизис без монитора у постели), warning — почему; locked — первая мера дана
   * (часть 95): отмечена, снять нельзя, warning — когда дана
   */
  treatments: { id: Id; name: string; warning?: string; disabled?: boolean; locked?: true }[];
  /** то же лечение — по группам (антибиотики, обезболивающие…) для экрана решения */
  treatmentGroups: { key: string; title: string; items: VisitView['treatments'] }[];
  /**
   * сверху экрана решения (вопрос 34): лечение, которое база называет при выбранном диагнозе и болезнях его группы, —
   * и нужное, и лишнее; выбранное — тоже; по алфавиту. Остальное — свёрнуто, с поиском
   */
  suggested: VisitView['treatments'];
  /**
   * «Практикант» (spec 2026-10-trainee): обследования, которые относятся к жалобе, — их карта показывает сверху,
   * остальное сворачивает; нет — уровень другой или пациент пришёл без жалоб (профосмотр)
   */
  focus?: Id[];
  /**
   * «Практикант» (часть 94, spec 2026-10-trainee-hint): опасные причины жалобы — исключена ли каждая и чем проверить её
   * важное; нет — уровень другой или пациент пришёл без жалоб
   */
  danger?: DangerHint;
  /** испытания «Смены» у вашего пациента (часть 91, spec 2026-10-challenges); нет — без условий */
  challenges?: readonly Challenge[];
  /** «Скупой главврач»: сколько осталось на обследования пациента из скольких, ₽ */
  budget?: { left: number; of: number };
  draft: Draft;
  /** название выбранного, но ещё не поставленного диагноза */
  draftDiagnosisName?: string;
  /** смена: можно отпустить ждать результатов и принять другого */
  canSendAway?: boolean;
  /** смена: ждать нечего, а ждёт кто-то срочнее — можно попросить подождать (часть 37) */
  canStepOut?: boolean;
  /**
   * смена: ждём результатов или его с обследования, а ждёт кто-то срочнее — строкой в полосе «Ждём» (замечание владельца
   * 24.10.2026): отпустить и принять срочного, а не ждать
   */
  urgentWaiting?: boolean;
  /** смена: сколько минут «Подождать» — до первого результата, до его возвращения или до приезда скорой */
  waitMinutes?: number;
  /** смена: что делается у постели и сколько минут (часть 37: ЭКГ в смотровой приёмного) */
  bedside?: Record<Id, number>;
  /** смена: привезённый скорой лежит в смотровой — монитор и первые меры (spec 2026-10-first-measures, часть 95) */
  measures?: FirstMeasuresView;
  /** смена: обследования, которые с умениями дня идут дольше или короче базы (spec 2026-10-skills), — их минуты */
  minutes?: Record<Id, number>;
  /**
   * смена: сроки по рекомендации — строками (часть 37); `done` — уже сделано: идущие — в шапке карты, сделанные — на
   * «Карте» (0.6.0)
   */
  targets?: CaseTarget[];
  /** смена: повторное обращение — строка для «Карты» */
  returnNote?: string;
  /** песочница: кто платит и что оплатит — строка для шапки */
  payerNote?: string;
  /** песочница: оплата закрытого приёма — на экране итога */
  payment?: string[];
  /** достижения, полученные этим приёмом, — названия */
  achievements?: string[];
  /** «Случай дня», повтор: чем засчитана первая попытка */
  firstTry?: string;
  /** Сводка предыдущего приёма того же дня до закрытия приложения. */
  previousVisit?: AttemptSummary;
  previousCare?: CareSummary;
  replayAim?: Aim;
  legacyDay?: true;
  /** приём ведёт нанятый врач — карта только для чтения, внизу «Забрать себе» (spec 2026-09-hired-doctors, часть 19) */
  colleague?: { id: string; doctor: string; away?: boolean; portrait?: StaffPortrait };
  /** закрытый приём нанятого врача — строка «Приём вёл…»; есть — на экране итога и «лечение врача» */
  byDoctor?: string;
  decision?: Decision;
  /**
   * разметка снимков (spec 2026-11-xray-marks, вопрос 76): `show` — контуры с подписями видны сразу («Практикант» и
   * «Студент», разбор, чужой приём), `find` — задача «Найдите на снимке» («Ординатор», «Врач»)
   */
  marks: 'show' | 'find';
  /** попытки задачи «Найдите на снимке» в этом приёме */
  looked: Look[];
}

/** Результаты, пришедшие разом: шаг — номер действия игрока, за которое они пришли. */
export interface Arrival {
  exam: Id;
  step: number;
  /** минуты от полуночи — для подписи «в 08:35» */
  at: number;
  obs: Observation[];
  /** повторный забор того же назначения (spec 2026-10-chapter-3, часть 39в): тропонин через час */
  repeat?: true;
  /** из карты (часть 91, «Нелюдимый врач») */
  card?: true;
}

/** Как назвать результат: повторный забор (часть 39в) — своим именем, «Тропонин через час». */
export const resultName = (exam: Id, repeat?: true): string => (repeat && db.exams[exam].repeat?.name.ru) || db.exams[exam].name.ru;

/** Всё, из чего строится вид приёма: у прототипа и у смены — свои источники. */
export interface CaseInput {
  /** Вне смены можно исключить спорный срок уже в ходе личного приёма. */
  single?: true;
  /** Только «Случай дня», где цель следующего приёма задаётся в процентах. */
  daily?: true;
  /** Доли сравниваются после двух раскрытых ответов «Летучки». */
  briefing?: true;
  /** Уже вычисленные доли только для открытых наблюдений текущего шага. */
  dayBeliefs?: Belief[];
  version: number;
  patient: Patient;
  /** часы — минуты от полуночи */
  clock: number;
  minutesSpent: number;
  money: number;
  step: number;
  arrived: Arrival[];
  pending: { exam: Id; readyAt: number; repeat?: true }[];
  /** ушёл на обследование в другой кабинет (0.5.12): что делают, когда вернётся — минуты от полуночи */
  away?: { exam: Id; back: number };
  /** приём закрывается (0.5.13): разбор ещё считается */
  finishing?: true;
  meanwhile: string[];
  urgent?: boolean;
  alarm?: boolean;
  done: Id[];
  draft: Draft;
  decision?: Decision;
  canSendAway?: boolean;
  canStepOut?: boolean;
  urgentWaiting?: boolean;
  waitMinutes?: number;
  bedside?: Record<Id, number>;
  minutes?: Record<Id, number>;
  /** аппараты у постели (часть 39а): лежит в смотровой приёмного — монитор; нет — в кабинете врача ничего */
  bedsideEquipment?: readonly Id[];
  /** своя реанимация (spec 2026-10-chapter-4, часть 47): есть свободная койка с ИВЛ — `free`, все заняты — `full`; нет — её нет */
  ricu?: 'free' | 'full';
  /** работающие кабинеты больницы (часть 53а): гемостаз — где работает эндоскопический кабинет */
  rooms?: readonly Id[];
  targets?: CaseTarget[];
  returnNote?: string;
  /** сложность: «Похоже на» — только у «Студента» (09-game-design.md §14); нет — «Студент» (прототип П4) */
  difficulty?: Difficulty;
  /** попытки задачи «Найдите на снимке» (spec 2026-11-xray-marks) */
  looked?: readonly Look[];
  /** испытания «Смены» (часть 91) и деньги «Скупого главврача» — как у вида */
  challenges?: readonly Challenge[];
  budget?: { left: number; of: number };
  /** сценарий «Зимний грипп» (часть 91): в эпидемию ОРВИ, грипп и пневмония вероятнее — «Похоже на» и подсказки знают */
  prior?: Prior;
  /** своя больница: обследования, которых здесь не сделать, — и почему (spec 2026-09-own-hospital) */
  unavailable?: Record<Id, string>;
  /** отделения больницы: из их болезней диагноз и «Похоже на» (часть 30); нет — терапия */
  departments?: readonly Id[];
  /** где лечить — что есть в этой больнице; нет — как в амбулатории: домой, в стационар, скорая */
  settings?: SettingOption[];
  payerNote?: string;
  payment?: string[];
  achievements?: string[];
  colleague?: { id: string; doctor: string; away?: boolean; portrait?: StaffPortrait };
  byDoctor?: string;
}

export function hhmm(min: number): string {
  const m = Math.floor(min);
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function patientName(p: Patient): string {
  const n = T.names;
  const first = p.sex === 'm' ? n.male : n.female;
  const surname = n.surnames[fnv1a(`${p.seed}:s`) % n.surnames.length];
  return `${p.sex === 'm' ? surname : n.feminine(surname)} ${first[fnv1a(`${p.seed}:f`) % first.length]}`;
}

/** Болезни, из которых выбирают диагноз: отделения больницы (с приёмным — и хирургия, часть 30); нет — терапия. */
export function candidates(departments: readonly Id[] = [DEPARTMENT]): Id[] {
  return Object.keys(db.conditions).filter(id => db.conditions[id].presenting && departments.includes(db.conditions[id].department));
}

/**
 * «Практикант» (spec 2026-10-trainee): обследования, которые относятся к жалобе. Болезни с этой жалобой — из тех, что
 * принимает больница, у которых жалоба пациента есть среди признаков записи; обследование относится к жалобе, если
 * проверяет признак такой болезни, кроме самих жалоб, её фактор риска или то, без чего она не бывает (курение, ХОБЛ),
 * или противопоказание к её лечению (аллергия на пенициллин). По жалобе, а не по выводу: список не подсказывает
 * диагноз, а настоящая болезнь пациента всегда среди болезней с его жалобой. Без жалоб (профосмотр) — ничего:
 * относится всё.
 */
export function complaintExams(patient: Pick<Patient, 'complaints'>, departments?: readonly Id[]): Id[] {
  const told = new Set(patient.complaints);
  if (told.size === 0) return [];
  const findings = new Set<Id>();
  // чем узнают о факторе риска, хронической болезни или противопоказании: признаки фактора, анамнез болезни
  const reveal = (id: Id) => {
    if (db.findings[id]) findings.add(id);
    for (const l of db.risks[id]?.findings ?? []) findings.add(l.f);
    for (const l of db.conditions[id]?.findings ?? []) if (db.findings[l.f]?.kind === 'hx') findings.add(l.f);
  };
  for (const id of candidates(departments)) {
    const c = db.conditions[id];
    if (!c.findings.some(l => told.has(l.f) && l.p > 0)) continue;
    for (const l of c.findings) if (!told.has(l.f)) findings.add(l.f);
    for (const r of c.risks ?? []) reveal(r.id);
    for (const r of c.requires ?? []) reveal(r);
    for (const tx of tacticsTreatments(c)) for (const x of db.treatments[tx]?.contraindications ?? []) reveal(x.id);
  }
  return Object.keys(db.exams).filter(e => db.exams[e].checks.some(x => findings.has(x.f))).sort();
}

/** Жалобы и всё, что пришло, — как для вывода. */
export function observationsOfCase(patient: Patient, arrived: readonly Arrival[]): Observation[] {
  return [...complaintObservations(patient), ...arrived.flatMap(a => a.obs)];
}

export function beliefsOf(patient: Patient, obs: readonly Observation[], departments?: readonly Id[]): Belief[] {
  const facts = interviewFacts(obs);
  return posterior(db, candidates(departments), facts, contextOf(db, patient, facts));
}

/** Противопоказание — фактор риска (аллергия) или состояние. */
export function riskName(id: Id): string {
  return db.risks[id]?.name.ru ?? db.conditions[id]?.name.ru ?? id;
}

/** Группа лечения для списка — по классу препарата; без класса — режим и советы. */
const TX_GROUPS: [string, string[]][] = [
  ['antibiotics', ['antibiotic']],
  ['antivirals', ['antiviral']],
  ['pain', ['analgesic', 'antimigraine']],
  // противосудорожные (spec 2026-10-chapter-3, часть 44в): бензодиазепин и вальпроевая кислота в вену при
  // эпилептическом статусе, свой противоэпилептический препарат при эпилепсии
  ['seizures', ['anticonvulsant']],
  ['breathing', ['bronchodilator', 'asthma', 'steroid.systemic']],
  // кислород через маску (spec 2026-10-chapter-3, часть 38б): при низкой сатурации; с частью 43в — маска CPAP
  ['oxygen', ['oxygen']],
  ['nose', ['nasal', 'steroid.intranasal', 'antihistamine']],
  // глаза (spec 2026-10-chapter-3, часть 44б): искусственная слеза и гель при лагофтальме
  ['eyes', ['ophthalmic']],
  // сердце и сосуды: с частью 33а — антикоагулянты, компрессионный трикотаж и гель при тромбофлебите;
  // с частью 33б — эпинефрин при анафилактическом шоке (АТХ C01CA24 — сердечно-сосудистая система);
  // с частью 39а — тромболизис при инфаркте; с частью 39г — статин (АТХ C10 — сердечно-сосудистая система);
  // с частью 42а — кардиоверсия, амиодарон и верапамил при фибрилляции предсердий; с частью 42в — атропин,
  // допамин и наружная стимуляция при АВ-блокаде; с частью 43в — фуросемид в вену при сердечной недостаточности;
  // с частью 43д — колхицин при перикардите
  ['heart', ['antihypertensive', 'antiplatelet', 'antianginal', 'anticoagulant', 'vascular', 'adrenergic', 'thrombolytic', 'lipid', 'antiarrhythmic', 'anticholinergic', 'diuretic', 'cardiac']],
  // противодиарейные (spec 2026-10-chapter-4, часть 49б): лоперамид — при кишечных инфекциях не нужен или вреден; с частью
  // 54а — лактулоза при кровотечении из вен пищевода и печёночной энцефалопатии, орнитин при ней (АТХ A05 — болезни печени)
  ['digestive', ['acid', 'antidiarrheal', 'laxative', 'liver']],
  // растворы для питья и капельница (часть 32д-2): и при кишечной инфекции, и при обширном ожоге; с частью 54а — альбумин
  // при циррозе с асцитом и спонтанном бактериальном перитоните
  ['fluids', ['rehydration', 'plasma']],
  // с частью 41в — гемостатики: протромбиновый комплекс, витамин K1, транексамовая кислота; с частью 44а — декстроза и
  // быстрые углеводы при гипогликемии (глюкагон — гормон); с частью 54б — тиамин при синдроме отмены алкоголя
  ['metabolic', ['antidiabetic', 'hormone', 'mineral', 'hemostatic', 'glucose', 'vitamin']],
  // травма (часть 32): гипсовая лонгета и закрытая репозиция
  ['trauma', ['immobilization']],
  // травма груди (часть 32в): плевральная пункция и дренирование
  ['drainage', ['drainage']],
  // раны (часть 32г-2): повязка, обработка со швом и без; анатоксин, вакцина, иммуноглобулины
  ['wounds', ['wound']],
  ['vaccines', ['vaccine']],
  // антидоты (spec 2026-10-chapter-4, часть 57а): налоксон при отравлении опиоидами
  ['antidotes', ['antidote']],
  // консультация нейрохирурга при кровоизлиянии (часть 41в), в том числе по телемедицине
  ['consult', ['consult']],
];

/**
 * Порядок групп лечения — для решения и энциклопедии. Ответ владельца на вопрос 73 (#215, вариант 2): сначала то, что
 * облегчает, — режим, жаропонижающие, нос, бронхи, — потом противовирусные и антибиотики, остальное — как в
 * `TX_GROUPS`. Порядок один для всех диагнозов: ответа он не подсказывает, а лист не начинается с антибиотиков.
 */
const TX_FIRST = ['regimen', 'pain', 'nose', 'breathing', 'antivirals', 'antibiotics'];
export const TX_GROUP_ORDER = [...TX_FIRST, ...TX_GROUPS.map(([k]) => k).filter(k => !TX_FIRST.includes(k))];

/** Группа по классу лечения; без класса — режим и советы. */
export function txGroupOfClass(cls: string | undefined): string {
  const c = cls ?? '';
  return TX_GROUPS.find(([, prefixes]) => prefixes.some(p => c === p || c.startsWith(`${p}.`)))?.[0] ?? 'regimen';
}

function txGroup(id: Id): string {
  return txGroupOfClass(db.treatments[id].class);
}

/** Всё лечение тактики болезни — все роли, и по значениям параметров (вопрос 34). */
function tacticsTreatments(c: Condition): Id[] {
  const roles = (t: Tactics | TacticsByParam) => [
    ...t.firstLine, ...t.acceptable, ...t.supportive, ...t.notIndicated, ...t.harmful, ...(t.plan ?? []), ...(t.prevent ?? []),
    ...membersOf(t.require), ...(t.preHospital ?? []), ...membersOf(t.beforeTransfer),
  ];
  return c.treatment ? [...roles(c.treatment), ...(c.treatment.byParam ?? []).flatMap(roles)] : [];
}

/**
 * Что предложить сверху (вопрос 34, замечание владельца 12.10.2026): при ОРВИ «Режим и обильное питьё» был в самом
 * низу списка, рядом с прививками, ранами и гипсом. Наверху — лечение, которое база называет при выбранном диагнозе и
 * болезнях его группы, — и нужное, и лишнее: при ОРВИ — режим и жаропонижающие, но и антибиотики, которые не нужны;
 * выбранное — тоже. По диагнозу игрока, а не по выводу: тот на уровне «Врач» подсказывал бы диагноз.
 */
export function suggestedTreatments(diagnosis: Id | undefined, chosen: readonly Id[]): Set<Id> {
  const c = diagnosis ? db.conditions[diagnosis] : undefined;
  const kin = c ? Object.values(db.conditions).filter(x => x.id === c.id || (c.group !== undefined && x.group === c.group)) : [];
  return new Set([...kin.flatMap(tacticsTreatments), ...chosen]);
}

function groupTreatments(items: VisitView['treatments']): VisitView['treatmentGroups'] {
  const titles = T.spikes.decision.txGroup;
  return TX_GROUP_ORDER
    .map(key => ({ key, title: titles[key], items: items.filter(x => txGroup(x.id) === key) }))
    .filter(g => g.items.length > 0);
}

/**
 * Лечение по группам с предупреждениями о том, что уже известно, — для смены плана на обходе;
 * `bedside` — аппараты у его койки (часть 39а): в палате монитора нет, в ПИТ — у каждой койки.
 */
export function treatmentGroupsFor(obs: readonly Observation[], bedside: readonly Id[] = [], rooms: readonly Id[] = []): VisitView['treatmentGroups'] {
  return groupTreatments(treatmentChoices(obs, bedside, undefined, rooms));
}

export function conditionChoices(departments?: readonly Id[]): { id: Id; name: string }[] {
  return candidates(departments).map(id => ({ id, name: db.conditions[id].name.ru })).sort((a, b) => (a.name < b.name ? -1 : 1));
}

export type DiagnosisGroup = { key: BodySystem; title: string; items: { id: Id; name: string }[] };

/** Диагнозы по системам органов — в порядке SYSTEMS; внутри — по алфавиту. */
export function diagnosisGroups(departments?: readonly Id[]): DiagnosisGroup[] {
  const all = conditionChoices(departments);
  return SYSTEMS
    .map(key => ({ key, title: T.spikes.decision.system[key], items: all.filter(c => db.conditions[c.id].system === key) }))
    .filter(g => g.items.length > 0);
}

/**
 * Выбор лечения: противопоказание, о котором пациент сказал, — предупреждение (`10` §8); лечению
 * у постели нужен его аппарат у постели (часть 39а) — без него кнопка серая, и сказано почему. Лечение
 * реанимации (spec 2026-10-chapter-4, часть 47) — ИВЛ — можно, если в ней есть свободная койка.
 */
function treatmentChoices(obs: readonly Observation[], bedside: readonly Id[] = [], ricu?: 'free' | 'full', rooms: readonly Id[] = []): VisitView['treatments'] {
  const known = knownFacts(db, obs);
  const knownIds = new Set([...known.risks, ...known.conditions]);
  // операцию выбирают не здесь, а «В операционную»: какая — по диагнозу (часть 28)
  return Object.values(db.treatments)
    .filter(x => x.kind !== 'surgery')
    .map(x => {
      const lack = bedsideLack(db, x.id, { bedside, rooms, ...(ricu === 'free' ? { ricu: true } : {}) });
      if (lack && x.place) return { id: x.id, name: x.name.ru, warning: ricu === 'full' ? T.spikes.patient.ricuFull : T.spikes.patient.onlyRicu, disabled: true };
      // лечение в кабинете (часть 53а): гемостаз — только где работает эндоскопический кабинет
      if (lack && x.room) return { id: x.id, name: x.name.ru, warning: T.spikes.patient.noRoom(db.rooms[x.room]?.gen.ru ?? x.room), disabled: true };
      if (lack) return { id: x.id, name: x.name.ru, warning: T.spikes.patient.noBedside(db.equipment[lack].gen.ru), disabled: true };
      const by = x.contraindications.find(k => knownIds.has(k.id));
      return { id: x.id, name: x.name.ru, warning: by ? T.spikes.patient.contraindicated(riskName(by.id)) : undefined };
    })
    .sort((a, b) => (a.name < b.name ? -1 : 1));
}

/**
 * Стенка инфаркта на ленте — из атрибута находки, как в её строке (часть 39а); у записи до появления
 * стенки — та, что строка называла тогда (`fallback` признака): нижняя.
 */
function wallOf(attr: string | undefined): Wall {
  const wall = attr ?? db.findings['ecg.st_elevation']?.fallback?.wall;
  return wall === 'anterior' || wall === 'lateral' ? wall : 'inferior';
}

/**
 * Снимок, лента и сектор УЗИ — по тому, что показало это обследование; частота на ленте — по
 * пульсу. `patientSeed` — зерно пациента: номера сломанных рёбер одни на обзорном снимке и на
 * снимке рёбер (часть 32в).
 */
function imageOf(exam: Id, obs: readonly Observation[], known: readonly Observation[], seed: number, patientSeed: number): ResultImage | undefined {
  const shown = (f: Id) => obs.find(o => o.f === f && o.shown);
  // сторона находки — из её атрибута, иначе — та, на которую жалуется пациент
  const complaintSide = [...obs, ...known].map(o => o.attrs?.side).find((x): x is 'right' | 'left' => x === 'right' || x === 'left') ?? 'right';
  const sideOf = (f: Id): 'right' | 'left' | undefined => {
    const o = shown(f);
    if (!o) return undefined;
    return o.attrs?.side === 'right' || o.attrs?.side === 'left' ? o.attrs.side : complaintSide;
  };
  if (exam === 'exam.xray_chest') {
    const side = shown('img.cxr_infiltrate')?.attrs?.side;
    // полость без описанных теней вокруг (тени не увидели) — рисуют и тени: полость в пустом лёгком не бывает
    const tb = shown('img.cxr_tb')?.attrs?.side ?? shown('img.cxr_cavity')?.attrs?.side;
    // травма груди: смещение средостения — при напряжённом пневмотораксе или массивной крови
    const air = sideOf('img.cxr_pneumothorax');
    const blood = sideOf('img.cxr_hemothorax');
    const shift = shown('img.cxr_mediastinal_shift') !== undefined;
    const ribs = sideOf('img.xr_rib_fracture');
    return {
      kind: 'xray',
      ...(side === 'right' || side === 'left' || side === 'both' ? { infiltrate: side } : {}),
      hyperinflation: shown('img.cxr_hyperinflation') !== undefined,
      ...(air ? { pneumothorax: { side: air, size: shown('img.cxr_pneumothorax_large') ? 'large' : 'small', ...(shift && !blood ? { tension: true } : {}) } } : {}),
      ...(blood ? { effusion: { side: blood, ...(shown('img.cxr_hemothorax_large') || (shift && !air) ? { massive: true } : {}), ...(air ? { air: true } : {}) } } : {}),
      ...(ribs ? { ribFractures: { side: ribs, ribs: fracturedRibs(patientSeed, shown('img.xr_rib_multiple') !== undefined) } } : {}),
      ...(shown('img.cxr_wide_mediastinum') ? { wideMediastinum: true } : {}),
      // сердечная недостаточность (часть 43в): отёк лёгких — с застоем, застой — без него
      ...(shown('img.cxr_edema') ? { congestion: 'edema' as const } : shown('img.cxr_congestion') ? { congestion: 'congestion' as const } : {}),
      ...(shown('img.cxr_cardiomegaly') ? { cardiomegaly: true } : {}),
      // туберкулёз (часть 110): сторона — из строки находки; полость — если её тоже показало
      ...(tb === 'right' || tb === 'left' || tb === 'both' ? { tb: { side: tb, ...(shown('img.cxr_cavity') ? { cavity: true } : {}) } } : {}),
      seed,
    };
  }
  // КТ-ангиография груди (часть 43а): расслоение — интима в восходящей и нисходящей аорте (тип A) или
  // только в нисходящей (тип B), по виду в строке находки; тромбоэмболия (часть 43б) — тромбы в ветвях
  // лёгочного ствола по стороне в строке; без них — обычный срез
  if (exam === 'exam.cta_chest') {
    const dissection = shown('img.cta_aortic_dissection');
    const pe = shown('img.cta_pe')?.attrs?.side;
    return {
      kind: 'chestCt', seed, findings: {
        ...(dissection ? { dissection: dissection.attrs?.extent === 'b' ? 'b' : 'a' } : {}),
        ...(pe !== undefined ? { pe: pe === 'right' || pe === 'left' ? pe : 'both' } : {}),
      },
    };
  }
  // ЭГДС (часть 53а-2): что показала — язва и что в её дне, разрыв кардии, кровь. Сосуд или сгусток, плоские пятна или
  // чистое дно — одна строка находки на два класса Форреста: какой из двух, решает зерно пациента. Плоские пятна (F2c) —
  // след недавнего кровотечения: без рвоты кровью и чёрного стула дно у язвы чистое (часть 53б)
  if (exam === 'exam.egd') {
    const ulcer = shown('img.egd_ulcer') !== undefined;
    const bleeding = shown('img.egd_bleeding') !== undefined;
    const stigmata = shown('img.egd_stigmata') !== undefined;
    const bled = known.some(o => o.shown && (o.f === 'sym.hematemesis' || o.f === 'sym.melena'));
    const odd = patientSeed % 2 === 1;
    const size = 0.35 + (patientSeed % 5) / 10;
    const base = bleeding ? 'bleeding' : stigmata ? (odd ? 'vessel' : 'clot') : bled && odd ? 'spots' : 'clean';
    // язва — её дно; разрыв без язвы — кардия; кровь без найденного источника — кровь в просвете. Гастрит (часть 53б) — на
    // стенке желудка, с язвой или без неё. Варикозные вены (часть 54а) — тоже в кардии, с разрывом или без него: кровь — из
    // разрыва, если он есть, иначе из вены
    const gastritis = shown('img.egd_gastritis') !== undefined ? { gastritis: true } : {};
    const tear = shown('img.egd_tear') !== undefined;
    const varices = shown('img.egd_varices') !== undefined;
    const cardia: EgdFindings = { ...(tear ? { tear: { bleeding, size } } : {}), ...(varices ? { varices: { bleeding: bleeding && !tear, size } } : {}) };
    const findings: EgdFindings = ulcer ? { ulcer: { base, size }, ...gastritis } : tear || varices ? cardia : bleeding ? { blood: true, ...gastritis } : gastritis;
    return { kind: 'egd', seed, findings };
  }
  // МРТ поясничного отдела (часть 58б): грыжа у корешка — купол в канал, перекрытый канал — грыжа во всю его глубину. Уровень —
  // по корешку, если осмотр его показал: не встаёт на пятку — L5, грыжа L4–L5; на носок или снижен ахиллов рефлекс — S1, грыжа
  // L5–S1; иначе — по зерну пациента. Пузырь переполнен у того, кто не может помочиться
  if (exam === 'exam.mri_spine') {
    const block = shown('img.mri_canal_block') !== undefined;
    const herniation = shown('img.mri_disc_herniation') !== undefined;
    const seen = (f: Id) => [...obs, ...known].some(o => o.f === f && o.shown);
    const level: DiscLevel = seen('sign.heel_walk_weak') ? 'L4-L5' : seen('sign.toe_walk_weak') || seen('sign.ankle_reflex_low') ? 'L5-S1' : patientSeed % 2 === 1 ? 'L4-L5' : 'L5-S1';
    const size = block ? 0.9 : herniation ? 0.35 + (patientSeed % 4) / 10 : 0;
    const bladder = seen('sym.urinary_retention') || seen('sign.bladder_distended');
    return { kind: 'spine', seed, findings: { ...(size > 0 ? { hernia: { level, size } } : {}), ...(bladder ? { bladder: 0.85 } : {}) } };
  }
  if (exam === 'exam.ecg') {
    const pulse = known.find(o => o.f === 'vital.tachycardia' && o.value !== undefined)?.value;
    const stemi = shown('ecg.st_elevation');
    // фибрилляция или трепетание (часть 42а) — по виду в строке находки: пилообразные волны F; с частью
    // 42б — наджелудочковая тахикардия с узкими комплексами и желудочковая с широкими
    const af = shown('ecg.af');
    // АВ-блокада (часть 42в): Мобитц II или полная — с узким или широким выскальзывающим ритмом
    const avb = shown('ecg.av_block');
    const rhythm: EcgFindings['rhythm'] = af ? (af.attrs?.kind === 'flutter' ? 'flutter' : 'af') : shown('ecg.vt') ? 'vt' : shown('ecg.svt') ? 'svt'
      : avb ? (avb.attrs?.kind === 'mobitz2' ? 'avb2m' : 'avb3') : undefined;
    return {
      kind: 'ecg',
      seed,
      // на ленте — то же, что в строках находок: депрессия ST с инверсией T — в V4–V6
      ecg: {
        // пульс не мерили — у тахикардии и блокады лента со своей частотой, у остальных — 72 в минуту; у Мобитц II
        // 3 : 2 пульс — две трети частоты предсердий
        ...(pulse !== undefined ? { rate: Math.round(rhythm === 'avb2m' ? (pulse * 3) / 2 : pulse) } : rhythm && ['svt', 'vt', 'avb2m', 'avb3'].includes(rhythm) ? {} : { rate: 72 }),
        ...(rhythm ? { rhythm } : {}),
        // полная блокада — узкий или широкий выскальзывающий ритм; при фибрилляции предсердий он ровный
        ...(avb && avb.attrs?.kind !== 'mobitz2' ? { escape: avb.attrs?.kind === 'narrow' ? 'narrow' as const : 'wide' as const } : {}),
        ...(stemi ? { stemi: wallOf(stemi.attrs?.wall) } : {}),
        ...(shown('ecg.st_depression') ? { stDepression: true, tInversion: 'lateral' as const } : {}),
        ...(shown('ecg.lvh') ? { lvh: true } : {}),
        // перикардит (часть 43д): подъём ST почти везде с депрессией PQ; большой выпот — низкий вольтаж и альтернация
        ...(shown('ecg.pericarditis') ? { pericarditis: true } : {}),
        ...(shown('ecg.low_voltage') ? { lowVoltage: true } : {}),
        // удлинённый QT (spec 2026-10-chapter-4, часть 56в): при гипокальциемии — длинный ровный ST
        ...(shown('ecg.qt_long') ? { longQt: true } : {}),
      },
    };
  }
  if (exam === 'exam.xray_abdomen') {
    return { kind: 'abdomen', freeGas: shown('img.xr_free_gas') !== undefined, levels: shown('img.xr_bowel_levels') !== undefined, seed };
  }
  if (exam === 'exam.us_abdomen') {
    // что нашли, то и на картинке: отросток — «мишенью»; иначе желчный пузырь — с камнями и
    // утолщённой стенкой, если их показало УЗИ, или обычный
    if (shown('img.us_appendicitis')) return { kind: 'us', view: 'appendix', appendix: 0.8, seed };
    if (shown('img.us_diverticulitis')) return { kind: 'us', view: 'colon', diverticulum: 0.8, seed };
    return { kind: 'us', view: 'gallbladder', stones: shown('img.us_gallstones') ? 3 : 0, wall: shown('img.us_cholecystitis') ? 0.8 : 0, seed };
  }
  // почка (часть 30г): расширенная лоханка — если её показало УЗИ; с частью 52б — и отёк паренхимы
  if (exam === 'exam.us_kidney') {
    return { kind: 'us', view: 'kidney', pelvis: shown('img.us_hydronephrosis') ? 0.8 : 0, edema: shown('img.us_kidney_edema') ? 0.8 : 0, seed };
  }
  // вены ноги (часть 33а): тромб в глубокой вене — на любом уровне, в подкожной, гематома надрыва
  if (exam === 'exam.us_leg_veins') {
    const deep = shown('img.us_dvt_prox') || shown('img.us_dvt_calf') || shown('img.us_dvt_iliac');
    return { kind: 'us', view: 'vein', deep: deep ? 1 : 0, superficial: shown('img.us_superficial_thrombus') ? 1 : 0, tear: shown('img.us_muscle_tear') ? 0.8 : 0, seed };
  }
  // артерии ноги (часть 33б): тот же срез бедра, в артерии — тромб или эмбол, если его показало УЗИ
  if (exam === 'exam.us_leg_arteries') return { kind: 'us', view: 'vein', arterial: shown('img.us_artery_occluded') ? 1 : 0, seed };
  // КТ головы (часть 40): кровь внутри черепа — светлое пятно в веществе на стороне находки; без
  // неё — обычный срез. С частью 41в — и КТ-ангиография (её первая серия — без контраста): гематома —
  // пятно по объёму, больше 30 см³ — со смещением срединных структур; кровь под паутинной оболочкой —
  // светлые борозды и щели
  if (exam === 'exam.ct_head' || exam === 'exam.cta_head' || exam === 'exam.mri_head') {
    const mri = exam === 'exam.mri_head';
    const hematoma = shown('img.ct_hematoma_large') ?? shown('img.ct_hematoma');
    const sah = shown('img.ct_sah') !== undefined;
    const blood = shown('img.ct_blood') ? sideOf('img.ct_blood') : undefined;
    const side = hematoma ? sideOf(hematoma.f) : !sah ? blood : undefined;
    // площадь пятна на срезе — как объём в степени 2/3; 80 см³ — наибольшее
    const size = hematoma?.value !== undefined ? Math.min(1, Math.max(0.15, (hematoma.value / 80) ** (2 / 3))) : 0.45;
    const shift = hematoma?.value !== undefined && hematoma.value >= 30 ? Math.min(1, (hematoma.value - 20) / 60) : 0;
    // без крови — клин от коры (часть 50б): очаг в височной доле или свежий очаг ишемии — их ищет только МРТ, на её срезе
    // они светлые; на срезе один очаг — кровь, потом воспаление, потом ишемия
    const temporal = sideOf('img.temporal_lesion');
    const ischemia = mri ? sideOf('img.mri_ischemia') : undefined;
    const wedgeSide = side || sah ? undefined : temporal ?? ischemia;
    const wedge = wedgeSide ? { density: mri ? 'high' as const : 'low' as const, shape: 'wedge' as const, side: wedgeSide, region: 'middle' as const, size: temporal ? 0.55 : 0.65 } : undefined;
    return {
      kind: 'head', seed,
      findings: {
        ...(side ? { focus: { density: 'high' as const, shape: 'blob' as const, side, region: 'middle' as const, size } } : wedge ? { focus: wedge } : {}),
        ...(side && shift > 0 ? { shift } : {}),
        ...(sah ? { sah: 0.7 } : {}),
      },
      ...(mri ? { mode: 'mri' as const } : {}),
    };
  }
  // кости (часть 32): что нашёл рентгенолог — линия перелома, смещение, признаки нестабильности;
  // сторона — из жалобы или находки
  const bone = BONE_EXAMS[exam];
  if (bone) {
    const fractures: BoneFracture[] = [];
    for (const [f, fracture] of bone.fractures) if (shown(f)) fractures.push(...fracture);
    // рёбра (часть 32в): номера — от зерна пациента, как на обзорном снимке; три и больше — соседние
    const ribs = fractures.some(x => x.site === 'rib') ? fracturedRibs(patientSeed, shown('img.xr_rib_multiple') !== undefined) : [];
    const all = [...fractures.filter(x => x.site !== 'rib'), ...ribs.map(rib => ({ site: 'rib' as const, rib, displacement: 0.3 }))];
    // одно место — одна запись: сильнее смещение — то, что видно
    const bySite = new Map<string, BoneFracture>();
    for (const x of all) {
      const key = x.rib !== undefined ? `${x.site}${x.rib}` : x.site;
      if ((bySite.get(key)?.displacement ?? -1) < (x.displacement ?? 0)) bySite.set(key, x);
    }
    // выпот в колене (часть 32д) — если его показал снимок
    const effusion = bone.effusion !== undefined && shown(bone.effusion) !== undefined;
    return { kind: 'bone', view: bone.view, side: complaintSide, fractures: [...bySite.values()], ...(effusion ? { effusion } : {}), seed };
  }
  return undefined;
}

/**
 * Снимки костей (часть 32): вид и что рисует каждая находка — линия перелома, смещение (0–1),
 * нестабильный перелом: у лучевой — сильнее смещение, у голеностопа — обе лодыжки и сдвиг таранной;
 * `effusion` — находка выпота в суставе (колено, часть 32д).
 */
const BONE_EXAMS: Record<Id, { view: BoneFindings['view']; fractures: [Id, BoneFracture[]][]; effusion?: Id }> = {
  'exam.xray_wrist': {
    view: 'wrist',
    fractures: [
      ['img.xr_radius_fracture', [{ site: 'radius', displacement: 0 }]],
      ['img.xr_radius_displaced', [{ site: 'radius', displacement: 0.55 }]],
      ['img.xr_radius_unstable', [{ site: 'radius', displacement: 1 }]],
      ['img.xr_ulnar_styloid', [{ site: 'ulnar_styloid', displacement: 0.4 }]],
    ],
  },
  'exam.xray_ankle': {
    view: 'ankle',
    fractures: [
      ['img.xr_ankle_fracture', [{ site: 'fibula', displacement: 0 }]],
      ['img.xr_ankle_unstable', [{ site: 'fibula', displacement: 0.8 }, { site: 'medial_malleolus', displacement: 0.8 }]],
    ],
  },
  // часть 32д: надколенник — поперечная линия; разошлись отломки — верхний ушёл вверх; выпот
  'exam.xray_knee': {
    view: 'knee',
    fractures: [
      ['img.xr_patella_fracture', [{ site: 'patella', displacement: 0 }]],
      ['img.xr_patella_displaced', [{ site: 'patella', displacement: 0.9 }]],
    ],
    effusion: 'img.xr_knee_effusion',
  },
  // часть 32б: основание пятой плюсневой, шейка бедра, ключица — смещение как в прототипах части 31
  'exam.xray_foot': {
    view: 'foot',
    fractures: [
      ['img.xr_mt5_fracture', [{ site: 'mt5', displacement: 0 }]],
      ['img.xr_mt5_displaced', [{ site: 'mt5', displacement: 0.6 }]],
    ],
  },
  'exam.xray_hip': {
    view: 'hip',
    fractures: [
      ['img.xr_femoral_neck_fracture', [{ site: 'femoral_neck', displacement: 0 }]],
      ['img.xr_femoral_neck_displaced', [{ site: 'femoral_neck', displacement: 0.9 }]],
    ],
  },
  'exam.xray_clavicle': {
    view: 'clavicle',
    fractures: [
      ['img.xr_clavicle_fracture', [{ site: 'clavicle', displacement: 0 }]],
      ['img.xr_clavicle_displaced', [{ site: 'clavicle', displacement: 0.9 }]],
    ],
  },
  // часть 32в: снимок рёбер — перелом со ступенькой; сколько рёбер и какие — по зерну пациента
  'exam.xray_ribs': {
    view: 'ribs',
    fractures: [
      ['img.xr_rib_fracture', [{ site: 'rib' }]],
      ['img.xr_rib_multiple', [{ site: 'rib' }]],
    ],
  },
};

/** Плотность инфильтрата на снимке — одна: вид знает сторону, а не тяжесть. */
const DENSITY = 0.75;

/** Находки обзорного снимка груди — из результата обследования: и рисунку, и разметке. */
export function chestFindingsOf(image: Extract<ResultImage, { kind: 'xray' }>): XrayFindings {
  return {
    ...(image.infiltrate ? { infiltrate: { side: image.infiltrate, density: DENSITY } } : {}),
    hyperinflation: image.hyperinflation,
    ...(image.pneumothorax ? { pneumothorax: image.pneumothorax } : {}),
    ...(image.effusion ? { effusion: image.effusion } : {}),
    ...(image.ribFractures ? { ribFractures: image.ribFractures } : {}),
    wideMediastinum: image.wideMediastinum,
    ...(image.congestion ? { congestion: { edema: image.congestion === 'edema' } } : {}),
    cardiomegaly: image.cardiomegaly,
    ...(image.tb ? { tb: image.tb } : {}),
  };
}

/** Находки обзорного снимка живота: то, что нашёл рентгенолог, — крупно. */
export const abdomenFindingsOf = (image: Extract<ResultImage, { kind: 'abdomen' }>) => ({ freeGas: image.freeGas ? 0.8 : 0, levels: image.levels ? 0.8 : 0 });

/** Какие находки базы обводит каждое место снимка груди и живота — первая показанная. */
const CHEST_MARKS: Record<ChestMarkKey, Id[]> = {
  infiltrate: ['img.cxr_infiltrate'],
  air: ['img.cxr_pneumothorax', 'img.cxr_pneumothorax_large'],
  fluid: ['img.cxr_hemothorax', 'img.cxr_hemothorax_large'],
  rib: ['img.xr_rib_fracture', 'img.xr_rib_multiple'],
  mediastinum: ['img.cxr_wide_mediastinum'],
  heart: ['img.cxr_cardiomegaly'],
  congestion: ['img.cxr_congestion'],
  edema: ['img.cxr_edema'],
  tb: ['img.cxr_tb'],
  cavity: ['img.cxr_cavity'],
};
const ABDOMEN_MARKS: Record<AbdomenMarkKey, Id[]> = { freeGas: ['img.xr_free_gas'], levels: ['img.xr_bowel_levels'] };

/**
 * Разметка снимка (spec 2026-11-xray-marks): каждое место, которое есть на рисунке и о котором есть показанная строка
 * результата. Контуры — из той же геометрии и того же зерна, что рисунок.
 */
function marksOf(exam: Id, image: ResultImage, lines: readonly Line[]): ImageMark[] {
  const label = T.spikes.patient.viewer.marks;
  const shownOf = (ids: readonly Id[]) => ids.find(f => lines.some(l => l.f === f && l.shown));
  const out: ImageMark[] = [];
  const add = (ids: readonly Id[], text: string, area: MarkArea | undefined) => {
    const f = shownOf(ids);
    if (f && area && !out.some(m => m.f === f)) out.push({ f, label: text, area });
  };
  if (image.kind === 'xray') {
    const m = chestMarks(chestFindingsOf(image), image.seed);
    for (const k of Object.keys(CHEST_MARKS) as ChestMarkKey[]) add(CHEST_MARKS[k], label[k], m[k]);
  } else if (image.kind === 'abdomen') {
    const m = abdomenMarks(abdomenFindingsOf(image), image.seed);
    for (const k of Object.keys(ABDOMEN_MARKS) as AbdomenMarkKey[]) add(ABDOMEN_MARKS[k], label[k], m[k]);
  } else if (image.kind === 'bone') {
    const bone = BONE_EXAMS[exam];
    const m = boneMarks(image, image.seed);
    for (const [site, area] of Object.entries(m)) {
      if (!bone || !area) continue;
      add(bone.fractures.filter(([, fr]) => fr.some(x => x.site === site)).map(([f]) => f), label.fracture, area);
    }
  }
  return out;
}

/** «Студенту» — до пяти гипотез с частотой (09-game-design.md §14). */
const HINTS = 5;
/** «Ординатор» (spec 2026-10-resident): «Похоже на» — до трёх, словами (09-game-design.md §14). */
const RESIDENT_HINTS = 3;

/** Верхняя версия видна всегда, следующие — пока их доля не округлится до нуля из десяти. */
export function hintCandidates(beliefs: readonly Belief[], limit = HINTS) {
  return beliefs.slice(0, limit).filter((b, i) => i === 0 || Math.round(b.p * 10) > 0);
}

/**
 * Уверенность словами (FR-DX-8, spec 2026-10-resident): пять слов шкалы, как в «Words of Estimative Probability»
 * Шермана Кента (1964), — от «едва ли» до «почти наверняка»; границы 1, 3, 6 и 9 из 10 — игровая оценка.
 */
export function confidenceWord(p: number): string {
  const w = T.spikes.differential.words;
  return p >= 0.9 ? w[4] : p >= 0.6 ? w[3] : p >= 0.3 ? w[2] : p >= 0.1 ? w[1] : w[0];
}

/**
 * Правила решения к жалобе пациента (часть 32): есть признак правила — что оно велит («Снимок
 * нужен: …»); проверили все и ни одного — «перелом маловероятен»; иначе — что осталось проверить.
 * С части 32г — и дополнительные признаки, возраст и «правило не применяется».
 */
function rulesOf(p: Patient, obs: readonly Observation[]): VisitView['rules'] {
  const t = T.spikes.patient;
  const names = (ids: Id[]) => ids.map(f => lowerFirst(db.findings[f].name.ru));
  const known = knownOf(obs);
  // правило о самом обследовании (spec 2026-10-chapter-4, часть 50а: «Можно ли пункцию») — только когда применимо: при
  // менингеальных знаках или геморрагической сыпи, а не у каждого с головной болью
  const shown = (r: Rule) => !r.decides?.startsWith('exam.') || checkRule(r, p, known).applies === true;
  return rulesFor(db, p).filter(shown).map(r => {
    const x = checkRule(r, p, known);
    const age = r.age?.main !== undefined ? t.ruleAgeOver(r.age.main) : r.age?.from !== undefined ? t.ruleAgeFrom(r.age.from) : undefined;
    const main = [...names(x.main), ...(x.ageMain && age ? [age] : [])];
    const minor = [...names(x.minor), ...(x.ageMinor && r.age?.minor ? [t.ruleAgeRange(r.age.minor[0], r.age.minor[1])] : [])];
    // шкала с баллами (часть 41б): сколько набрано и за какие пункты
    const counted = (r.points?.items ?? []).filter(i => known(i.f) === true && !(i.unless ?? []).some(u => known(u) === true)).map(i => i.f);
    // возраст — по своей полосе, пол — если за него балл (часть 42а: CHA₂DS₂-VASc)
    const band = r.points ? ageBand(r.points, p.age) : undefined;
    const byAge = band ? [band.to !== undefined ? t.ruleAgeRange(band.from, band.to) : t.ruleAgeFrom(band.from)] : [];
    const bySex = r.points?.sex?.[p.sex] ? [t.ruleSex(p.sex)] : [];
    const scored = r.points && x.points ? t.rulePoints(x.points.min, [...byAge, ...bySex, ...names(counted)].join(', ')) : undefined;
    const why = scored ?? (main.length > 0 ? main.join(', ') : t.ruleMinor(minor.join(', ')));
    const no = x.points && x.points.min === x.points.max && x.applies !== false ? t.rulePointsNo(x.points.min, r.texts.no.ru) : r.texts.no.ru;
    const text =
      x.verdict === 'yes' ? t.ruleYes(r.texts.yes.ru, why)
      : x.verdict === 'no' ? (x.applies === false ? r.texts.na?.ru ?? r.texts.no.ru : no)
      : t.ruleCheck(names(x.left).join(', '));
    return { id: r.id, name: r.name.ru, text };
  });
}

/** Что о строке известно врачу (0.6.8, вопрос 49): есть у пациента, нет или ещё неизвестно — цветом значка строки. */
export type Known = 'present' | 'absent' | 'unknown';

/** Довод карточки гипотезы — строкой; признак и что о нём известно — для значка (0.6.8). */
export interface Evidence {
  text: string;
  f: Id;
  state: Known;
}

/** Гипотеза дифференциального ряда игрока (FR-DX-7, spec 2026-10-differential): доводы — строками, по убыванию частоты. */
export interface HypothesisView {
  id: Id;
  name: string;
  /** «7 из 10» — у «Практиканта» и «Студента»; у «Ординатора» — словом (`word`); у «Врача» уверенности нет (§14) */
  outOf10?: number;
  word?: string;
  estimate?: ModelEstimate;
  /** найденное, что при ней чаще, — есть */
  pro: Evidence[];
  /** найденное, чего она не объясняет, — есть; типичное, которого нет, — нет */
  con: Evidence[];
  /** типичное, которое не искали, — неизвестно */
  unchecked: (Evidence & { exam?: Id })[];
  /**
   * чем подтвердить: обследования из записи болезни — сделано ли и что показало (`state`: пришло и что-то нашло — есть,
   * ничего — нет, не сделано или ещё не пришло — неизвестно); пусто и `clinical` — по расспросу и осмотру
   */
  confirm: { name: string; done: boolean; exam: Id; state: Known }[];
  clinical?: true;
}

/**
 * Опасная причина жалобы у «Практиканта» (часть 94, spec 2026-10-trainee-hint, вопрос 57): болезнь больницы, которая
 * угрожает жизни и при этих жалобах бывает хотя бы у 1 из 100.
 */
export interface DangerView {
  id: Id;
  name: string;
  /** по найденному стала реже 1 из 1000 */
  excluded: boolean;
  /** чем проверить её непроверенное важное: на каждый признак — самое дешёвое обследование, без повторов */
  check: { exam: Id; name: string }[];
}

/** Подсказка «Практиканту» (часть 94): опасные причины и сколько важного при них проверено. */
export interface DangerHint {
  /** не исключённые — первыми; внутри — по тому, как часты при этих жалобах */
  causes: DangerView[];
  /** важное при опасных причинах (`dangerHint`), кроме жалоб: проверено из всего — без повторов */
  checked: number;
  important: number;
}

/** Опасная причина — угрожает жизни и при этих жалобах бывает хотя бы у 1 из 100 (часть 94). */
export const DANGER_FLOOR = 0.01;
/** Исключена — по найденному стала реже 1 из 1000 (часть 94). */
export const DANGER_GONE = 0.001;
/** «Обычно» — полоса базы (`tools/content/schema.ts`): признак есть у трёх из четырёх с болезнью и чаще. */
const USUAL = 0.75;

/**
 * Подсказка «Практиканту» (часть 94, spec 2026-10-trainee-hint, вопрос 57, вариант 2): опасные причины жалобы — болезни
 * больницы, которые угрожают жизни и бывают хотя бы у 1 из 100 с такими жалобами, полом, возрастом и в такой сезон, или
 * стали так часты по найденному; исключена — по найденному стала реже 1 из 1000. Важное при ней — её красные флаги, то, чем
 * её подтверждают, и признаки, которые при ней бывают обычно, — кроме жалоб и того, что здесь нечем проверить. Всё — тем же
 * выводом, что «Похоже на»: по базе и тому, что врач узнал, без правды; есть ли болезнь у пациента, подсказка не говорит.
 */
function dangerHint(p: Patient, obs: readonly Observation[], c: CaseInput, beliefs: readonly Belief[]): DangerHint {
  const first = complaintObservations(p);
  const atStart = new Map(posterior(db, candidates(c.departments), first, contextOf(db, p, first, c.prior)).map(b => [b.id, b.p]));
  const now = new Map(beliefs.map(b => [b.id, b.p]));
  const told = new Set(p.complaints);
  // проверено — что спросили, осмотрели или назначили: и пока результат не пришёл
  const checked = new Set([...obs.map(o => o.f), ...c.done.flatMap(e => db.exams[e]?.checks.map(x => x.f) ?? [])]);
  const important = new Set<Id>();
  const causes = [...atStart.keys()]
    .filter(id => db.conditions[id].severity === 'critical' && Math.max(atStart.get(id) ?? 0, now.get(id) ?? 0) >= DANGER_FLOOR)
    .map(id => {
      const cond = db.conditions[id];
      const own = new Set(cond.findings.map(l => l.f));
      const confirms = cond.confirm === 'clinical' ? [] : cond.confirm.flatMap(e => db.exams[e]?.checks.filter(x => own.has(x.f) && !x.given).map(x => x.f) ?? []);
      // обычное — у самой болезни (и того, без чего она не бывает), не у этого пациента
      const usual = [...own].filter(f => findingProbability(db, f, [id, ...(cond.requires ?? [])], [], 1, p) >= USUAL);
      const check = new Set<Id>();
      for (const f of new Set([...(cond.redFlags ?? []), ...confirms, ...usual])) {
        if (told.has(f) || db.findings[f]?.evidence === false) continue;
        const exam = examsFor(db, f, p).find(e => !c.unavailable?.[e]);
        if (!exam) continue;
        important.add(f);
        if (!checked.has(f)) check.add(exam);
      }
      return {
        id,
        name: cond.name.ru,
        excluded: (now.get(id) ?? 0) < DANGER_GONE,
        check: [...check].sort((a, b) => db.exams[a].cost - db.exams[b].cost || (a < b ? -1 : 1)).map(exam => ({ exam, name: db.exams[exam].name.ru })),
        at: atStart.get(id) ?? 0,
      };
    })
    .sort((a, b) => Number(a.excluded) - Number(b.excluded) || b.at - a.at || (a.id < b.id ? -1 : 1))
    .map(({ at: _, ...x }) => x);
  return { causes, checked: [...important].filter(f => checked.has(f)).length, important: important.size };
}

/** Что показало обследование (0.6.8): пришло и что-то нашло — есть, ничего — нет; не сделано или не пришло — неизвестно. */
function arrivedState(arrived: readonly Arrival[], exam: Id): Known {
  const got = arrived.filter(a => a.exam === exam);
  if (got.length === 0) return 'unknown';
  return got.some(a => a.obs.some(o => o.shown)) ? 'present' : 'absent';
}

function showPercent(c: CaseInput) {
  return c.single && c.daily && c.difficulty === undefined && !c.decision;
}

/**
 * Доводы за каждую гипотезу ряда и против неё (`evidenceFor`): что найдено, чего нет, что типичное не проверено и чем
 * подтвердить. Уверенность — из того же вывода, что «Похоже на».
 */
function differentialOf(p: Patient, obs: readonly Observation[], c: CaseInput, context: () => InferContext, beliefs?: readonly Belief[], diagnoses = c.draft.hypotheses ?? []): HypothesisView[] {
  const ids = diagnoses.filter(id => db.conditions[id]);
  if (ids.length === 0) return [];
  const t = T.spikes.differential;
  const ctx = context();
  const share = new Map(beliefs?.map(b => [b.id, b.p]));
  const { conflicts, disputed } = interviewEvidence(obs);
  const detail = (f: string) => [...conflicts.values()].some(set => set.has(f));
  const name = (f: Id) => db.findings[f]?.name.ru ?? f;
  // «у 10 из 10» — только почти у всех: 95 из 100 — это «у 9 из 10», а не «всегда»
  const n = (x: number) => (x >= 0.995 ? 10 : Math.min(9, Math.round(x * 10)));
  return ids.map(id => {
    const cond = db.conditions[id];
    const ev = evidenceFor(db, id, obs, ctx, p, c.done);
    return {
      id,
      name: cond.name.ru,
      ...(beliefs ? (c.difficulty === 'resident' ? { word: confidenceWord(share.get(id) ?? 0) } : { outOf10: n(share.get(id) ?? 0) }) : {}),
      ...(beliefs && (showPercent(c) || (c.single && c.briefing && !c.decision && c.difficulty === undefined))
        ? { estimate: displayedConfidence(share.get(id) ?? 0) } : {}),
      pro: ev.pro.map(x => detail(x.f) || disputed.has(x.f)
        ? { text: T.spikes.talk.disputedYes(name(x.f)), f: x.f, state: 'unknown' as const }
        : { text: t.pro(name(x.f), n(x.p)), f: x.f, state: 'present' as const }),
      con: ev.con.map(x => (x.kind === 'absent' && (conflicts.has(x.f) || disputed.has(x.f))
        ? { text: T.spikes.talk.disputedNo(name(x.f)), f: x.f, state: 'unknown' as const }
        : disputed.has(x.f) ? { text: T.spikes.talk.disputedYes(name(x.f)), f: x.f, state: 'unknown' as const }
        : x.kind === 'absent' ? { text: t.absent(name(x.f), n(x.p)), f: x.f, state: 'absent' as const }
        : { text: t.unexplained(name(x.f)), f: x.f, state: 'present' as const })),
      unchecked: ev.unchecked.map(x => ({
        text: t.unchecked(name(x.f), n(x.p), x.exam ? lowerFirst(db.exams[x.exam].name.ru) : undefined, x.exam ? c.unavailable?.[x.exam] : undefined),
        f: x.f, state: 'unknown' as const, ...(x.exam ? { exam: x.exam } : {}),
      })),
      confirm: cond.confirm === 'clinical' ? [] : cond.confirm.map(e => ({ name: db.exams[e]?.name.ru ?? e, done: c.done.includes(e), exam: e, state: arrivedState(c.arrived, e) })),
      ...(cond.confirm === 'clinical' ? { clinical: true as const } : {}),
    };
  });
}

/**
 * «Обновить гипотезы» (spec 2026-10-publish-ready, часть 105): гипотезы ряда, которых больше нет в «Похоже на», — по
 * порядку ряда. Где «Похоже на» нет («Врач»), обновлять не по чему — пусто.
 */
export function staleHypotheses(v: Pick<VisitView, 'hints' | 'differential'>): Id[] {
  if (v.hints.length === 0) return [];
  const likely = new Set(v.hints.map(h => h.id));
  return v.differential.filter(h => !likely.has(h.id)).map(h => h.id);
}

/**
 * Ответ без повторов (spec 2026-10-publish-ready, часть 103): «нет», которое целиком сказано другим «нет» того же
 * ответа, не пишется — «Зрачки обычной ширины» при «Зрачки обычной ширины, на свет реагируют живо»; одинаковое — один
 * раз. Найденное не трогается.
 */
export function withoutRepeats<L extends Pick<Line, 'text' | 'shown'>>(lines: readonly L[]): L[] {
  const key = (l: L) => l.text.toLowerCase().replace(/[.\s]+$/, '');
  const said = lines.filter(l => !l.shown).map(key);
  const kept = new Set<string>();
  return lines.filter(l => {
    if (l.shown) return true;
    const k = key(l);
    if (kept.has(k) || said.some(o => o !== k && (o.startsWith(`${k},`) || o.startsWith(`${k} `)))) return false;
    kept.add(k);
    return true;
  });
}

// Вариант «нет» у некоторых уточнений описывает вариант уже найденного признака.
// Не приписываем пациенту основное событие по отрицательному ответу о его деталях.
export function replyContext(known: readonly Pick<Observation, 'f' | 'shown'>[]) {
  const { uncertain, keep, conflicts, qualifications, disputed } = interviewEvidence(known);
  const related = (f: string) => {
    if (f === 'hx.vomiting_before_blood') return 'sym.hematemesis';
    if (f === 'img.egd_stigmata') return 'img.egd_ulcer';
    // Оба «нет» в базе описывают уже известные приступы при нагрузке.
    if (exertionDetail(f)) return 'sym.chest_pain_exertion';
  };
  const confirmed = (f: string) => known.some(x => x.f === f && x.shown);
  return {
    uncertain, conflicts, qualifications, disputed,
    caution(rows: readonly Pick<Observation, 'f' | 'shown'>[]) {
      const names = qualifications(rows).map(id => db.findings[id].name.ru);
      return names.length ? T.spikes.talk.inconsistent(names.join('», «')) : undefined;
    },
    visible(o: Pick<Observation, 'f' | 'shown'>) {
      if (!keep(o)) return false;
      const parent = related(o.f);
      return o.shown || ((!parent || confirmed(parent)) && (db.findings[o.f]?.texts.absent?.length ?? 0) > 0);
    },
    text(o: Pick<Observation, 'f' | 'shown'>, phrase: string) {
      if (!o.shown && o.f === 'sym.fatty_food' && !confirmed('sym.epigastric_pain')) {
        return T.spikes.talk.noFattyFood;
      }
      // Отсутствие конкретной особенности не означает, что всё в норме.
      if (!o.shown && T.spikes.talk.specificNo[o.f]) return T.spikes.talk.specificNo[o.f];
      // Не превращаем «не дольше недели» в утверждение «кашляю несколько дней».
      // Положительный короткий срок не должен ограничивать более длинный сверху.
      if (o.f === 'sym.cough_long') {
        if (!o.shown) return T.spikes.talk.noWeek;
        if (confirmed('sym.cough_3w') || confirmed('sym.chronic_cough')) return db.findings[o.f].name.ru;
      }
      if (o.f === 'sym.cough_3w') {
        if (!o.shown) return T.spikes.talk.noThreeWeeks;
        if (confirmed('sym.chronic_cough')) return db.findings[o.f].name.ru;
      }
      const parent = related(o.f);
      if (o.shown && parent && !confirmed(parent) && known.some(x => x.f === parent)) return T.spikes.talk.conflict(phrase);
      if (!o.shown && o.f === 'img.egd_bleeding') return T.spikes.talk.noBleedingNow;
      return phrase;
    },
  };
}

export function makeCaseView(c: CaseInput): VisitView {
  const p = c.patient;
  const obs = observationsOfCase(p, c.arrived);
  const reply = replyContext(obs);
  // Только реплики, которые игрок уже получил. Для разбора расхождения
  // воспроизводим исходную фразу без сокращения и отдельным списком.
  const conflict: Line[] = reply.uncertain ? obs.filter(o => reply.uncertain?.has(o.f)).map(o => ({
    f: o.f, shown: o.shown, exam: o.exam, text: o.exam === 'complaint'
      ? complaintText(db, o, p.sex, p.seed) : observationText(db, o, p.sex, p.seed),
  })) : [];
  const found = new Set((c.looked ?? []).filter(x => x.hit).map(x => x.f));
  const line = (o: Observation): Line => ({
    f: o.f,
    shown: o.shown,
    exam: o.exam,
    text: o.exam === 'complaint' ? complaintText(db, o, p.sex, p.seed) : reply.text(o, observationText(db, o, p.sex, p.seed)),
    ...(reply.disputed.has(o.f) ? { conflictingReply: true as const } : {}),
    ...(o.shown && found.has(o.f) ? { self: true as const } : {}),
  });
  // уточнения, которых нет, отдельной строкой не пишутся (часть 32в): у такого признака нет текста
  // «нет» — «пневмоторакса нет» скажет основной признак, а «средостение не смещено» уже лишнее
  const visible = reply.visible;
  const treatments = treatmentChoices(obs, c.bedsideEquipment, c.ricu, c.rooms);
  const suggested = suggestedTreatments(c.draft.diagnosis, c.draft.treatments);
  // вывод для «Похоже на» и уверенности в гипотезах — у «Практиканта» и «Студента»; у «Врача» их нет (§14). Контекст
  // вывода — один на вид и только когда нужен: у «Врача» без гипотез его не считают
  let ctx: InferContext | undefined;
  const facts = c.single ? interviewFacts(obs) : obs;
  const context = () => (ctx ??= contextOf(db, p, facts, c.prior));
  const daily = showPercent(c) ? c.dayBeliefs : undefined;
  const beliefs = c.difficulty === 'doctor' ? undefined : daily ?? posterior(db, candidates(c.departments), facts, context());
  const differential = differentialOf(p, facts, c, context, beliefs);
  const chosen = c.decision?.diagnosis;
  const reviewHypothesis = chosen && db.conditions[chosen]
    ? differential.find(row => row.id === chosen) ?? differentialOf(p, facts, c, context, beliefs, [chosen])[0]
    : undefined;
  const truth = c.decision?.truth;
  const correctHypothesis = chosen && truth && truth !== chosen && db.conditions[truth]
    ? differential.find(row => row.id === truth) ?? differentialOf(p, facts, c, context, beliefs, [truth])[0]
    : undefined;
  return {
    version: c.version,
    title: `${patientName(p)}, ${T.spikes.patient.years(p.age)}, ${p.sex === 'm' ? T.spikes.patient.male : T.spikes.patient.female}`,
    ...(p.job ? { job: jobName(db, p.job, p.sex) } : {}),
    portrait: { key: fnv1a(`${p.seed}:portrait`), sex: p.sex, age: p.age, complaints: p.complaints },
    clock: hhmm(c.clock), clockMinutes: c.clock,
    minutesSpent: c.minutesSpent,
    money: c.money,
    complaints: complaintObservations(p).map(line),
    results: c.arrived.flatMap(a => a.obs).filter(visible).map(line),
    groups: c.arrived
      .map((a, i) => {
        const image = imageOf(a.exam, a.obs, obs, fnv1a(`${p.seed}:${a.exam}`), p.seed);
        const lines = withoutRepeats(a.obs.filter(visible).map(line));
        const duration = reply.uncertain && a.obs.some(o => reply.uncertain?.has(o.f))
          ? !c.single ? T.spikes.talk.shiftUnclear
            : reply.uncertain.has('sym.cough') ? T.spikes.talk.coughUnclear : T.spikes.talk.durationUnclear
          : undefined;
        const unclear = [duration, reply.caution(a.obs)].filter(Boolean).join(' ');
        const paired = reply.qualifications(a.obs).flatMap(f => {
          const no = obs.find(o => o.f === f && !o.shown);
          const details = obs.filter(o => o.shown && reply.conflicts.get(f)?.has(o.f)).map(line);
          if (!no || !details.length) return [];
          // Название проверяемого признака с ответом «нет» не выдаём
          // за действительное отсутствие признака в карте.
          return [{ general: { f, shown: false, exam: no.exam, text: db.findings[f].name.ru }, details }];
        });
        const marks = image ? marksOf(a.exam, image, lines) : [];
        return {
          key: `${i}:${a.exam}`, exam: a.exam, name: a.card ? T.challenges.fromCard(resultName(a.exam)) : resultName(a.exam, a.repeat), at: hhmm(a.at),
          ...(duration && conflict.length >= 2 ? { conflict } : {}),
          ...(duration && !c.single ? { countedConflict: true as const } : {}),
          ...(paired.length ? { paired } : {}),
          fresh: c.step > 0 && a.step === c.step, lines, ...(unclear ? { unclear } : {}), ...(image ? { image } : {}), ...(marks.length > 0 ? { marks } : {}),
          ...(a.card ? { card: true as const } : {}),
        };
      })
      .reverse(),
    freshCount: c.arrived.filter(a => c.step > 0 && a.step === c.step).reduce((n, a) => n + a.obs.filter(visible).length, 0),
    acted: c.step > 0,
    pending: c.pending.map(x => ({ exam: x.exam, name: resultName(x.exam, x.repeat), at: hhmm(x.readyAt) })),
    ...(c.away ? { away: T.spikes.patient.away(resultName(c.away.exam), hhmm(c.away.back)) } : {}),
    ...(c.finishing ? { finishing: true as const } : {}),
    meanwhile: c.meanwhile,
    ...(c.urgent ? { urgent: true } : {}),
    ...(c.alarm ? { alarm: true } : {}),
    done: c.done,
    unavailable: c.unavailable ?? {},
    // к фтизиатру (часть 110) — у любого врача: направить в противотуберкулёзный диспансер
    settings: c.settings ?? (['home', 'ward', 'phthisiatry', 'ambulance'] as const).map(key => ({ key, title: T.spikes.patient.setting[key] })),
    // «0 из 10» ничего не подсказывает — такие не показываем, первую — всегда
    diagnoses: diagnosisGroups(c.departments),
    hints: beliefs ? hintCandidates(beliefs, c.difficulty === 'resident' ? RESIDENT_HINTS : HINTS)
      .map(b => ({
        id: b.id, name: db.conditions[b.id].name.ru, outOf10: Math.round(b.p * 10),
        ...(c.difficulty === 'resident' ? { word: confidenceWord(b.p) } : {}),
        ...(showPercent(c) ? { estimate: displayedConfidence(b.p) } : {}),
      })) : [],
    ...(beliefs && !c.decision ? { interviewContext: { season: p.season, ...(p.job ? { job: p.job } : {}) } } : {}),
    differential, ...(reviewHypothesis ? { reviewHypothesis } : {}), ...(correctHypothesis ? { correctHypothesis } : {}),
    rules: c.difficulty === 'doctor' ? [] : rulesOf(p, obs),
    treatments,
    treatmentGroups: groupTreatments(treatments),
    suggested: treatments.filter(x => suggested.has(x.id)),
    ...(c.difficulty === 'trainee' && p.complaints.length > 0 ? { focus: complaintExams(p, c.departments) } : {}),
    ...(c.difficulty === 'trainee' && p.complaints.length > 0 && beliefs ? { danger: dangerHint(p, obs, c, beliefs) } : {}),
    ...(c.challenges && c.challenges.length > 0 ? { challenges: c.challenges } : {}),
    ...(c.budget ? { budget: c.budget } : {}),
    draft: c.draft,
    draftDiagnosisName: c.draft.diagnosis ? db.conditions[c.draft.diagnosis].name.ru : undefined,
    ...(showPercent(c) && beliefs && c.draft.diagnosis
      ? { draftEstimate: displayedConfidence(beliefs.find(b => b.id === c.draft.diagnosis)?.p ?? 0) } : {}),
    ...(c.canSendAway ? { canSendAway: true } : {}),
    ...(c.canStepOut ? { canStepOut: true } : {}),
    ...(c.urgentWaiting ? { urgentWaiting: true } : {}),
    ...(c.waitMinutes !== undefined ? { waitMinutes: c.waitMinutes } : {}),
    ...(c.bedside ? { bedside: c.bedside } : {}),
    ...(c.minutes ? { minutes: c.minutes } : {}),
    ...(c.targets && c.targets.length > 0 ? { targets: c.targets } : {}),
    ...(c.returnNote ? { returnNote: c.returnNote } : {}),
    ...(c.payerNote ? { payerNote: c.payerNote } : {}),
    ...(c.payment ? { payment: c.payment } : {}),
    ...(c.achievements && c.achievements.length > 0 ? { achievements: c.achievements } : {}),
    ...(c.colleague ? { colleague: c.colleague } : {}),
    ...(c.byDoctor ? { byDoctor: c.byDoctor } : {}),
    decision: c.decision,
    // разметка (вопрос 76): на лёгких уровнях — подсказкой, в разборе и у чужого приёма — всегда; иначе — задачей
    marks: c.decision || c.colleague || c.difficulty === undefined || c.difficulty === 'trainee' || c.difficulty === 'student' ? 'show' : 'find',
    looked: [...(c.looked ?? [])],
  };
}

/** Итог и разбор закрытого случая — словами (`10` §10). */
export function decisionOf(x: {
  patient: Patient; arrived: readonly Arrival[]; diagnosis: Id; verdict: Decision['verdict']; confidence: number;
  plan: { treatments: Id[]; setting: Setting }; ev: PlanEval; outcome: Outcome; score: CaseScore; review: ReviewData;
  targets?: readonly TargetResult[];
  fullScoring?: true;
  /** до решения сняли фибрилляцию желудочков разрядом под монитором (часть 39б) */
  arrest?: boolean;
}): Decision {
  const t = T.spikes.patient;
  const p = x.patient;
  const cond = db.conditions[p.truth.conditions[0].id];
  const outOf10 = (v: number) => Math.round(v * 10);
  // Сверяем только ответы, уже известные к моменту решения. Ни пометки, ни
  // сведения о не заданных вопросах в активной карте не появляются.
  const facts = new Set(p.truth.findings.map(a => a.f));
  const reply = replyContext(observationsOfCase(p, x.arrived));
  const disputed = x.arrived.flatMap((a, i) =>
    a.card || db.exams[a.exam]?.kind !== 'ask' ? [] : a.obs
      .filter(o => reply.visible(o) && o.shown !== facts.has(o.f))
      .map(o => ({ key: `${i}:${a.exam}`, f: o.f, shown: o.shown })));
  const raw = x.arrived.flatMap(a => a.obs);
  const uncertain = uncertainAnswers(raw);
  const seen = uncertain ? raw.filter(o => !uncertain.has(o.f)) : raw;
  const keys = ['accuracy', 'defensibility', 'thrift', 'treatment', 'setting', 'safety'] as const;
  const notes = x.score.notes.map(noteText);
  const referencePath = {
    exams: x.review.rational.exams.map(e => db.exams[e].name.ru),
    diagnosis: db.conditions[x.review.rational.diagnosis].name.ru,
  };
  return {
    diagnosis: x.diagnosis,
    verdict: x.verdict,
    truth: cond.id,
    truthName: cond.name.ru,
    outOf10: outOf10(x.confidence),
    pearls: (cond.pearls ?? []).map(v => v.ru),
    ...(disputed.length ? { disputed } : {}),
    causes: [
      ...p.truth.findings
        .filter(f => seen.some(o => o.f === f.f && o.shown) || p.complaints.includes(f.f))
        .map(f => ({ finding: db.findings[f.f].name.ru, cause: f.cause === 'leak' ? t.causeLeak : (db.conditions[f.cause]?.name.ru ?? db.risks[f.cause]?.name.ru ?? f.cause) })),
      ...falseFindings(p, seen),
    ],
    outcome: `${x.arrest ? `${t.outcome.arrest}. ` : ''}${outcomeText(x.outcome, x.plan.setting, p.sex === 'f')}`,
    ...(x.plan.setting === 'home' ? { courseNote: homeEffect(x.outcome, x.ev.effective, x.score.treatment) } : {}),
    confidence: x.confidence,
    referenceSolved: x.review.hardness.solved,
    ...(x.fullScoring ? { fullScoring: true as const } : {}),
    ...(x.score.notes.some(n => n.code === 'level.lenient') ? { lenient: true as const } : {}),
    grades: keys.map(k => ({
      key: k, label: t.grade[k], grade: x.score[k],
      notes: x.score.notes.flatMap((n, i) => concerns(k, n.code) ? [notes[i]] : []),
    })),
    overall: x.score.overall,
    notes,
    ...(x.targets && x.targets.length > 0
      ? { targets: { grade: worstGrade(x.targets.map(r => r.grade)), lines: x.targets.map(r => targetLineOf(r)) } }
      : {}),
    // не лекарство — «лечение выбора» (часть 32)
    plan: x.ev.roles.map(r => ({ name: db.treatments[r.tx].name.ru, role: (db.treatments[r.tx].kind !== 'drug' ? t.roleTx[r.role] : undefined) ?? t.role[r.role] })),
    settingName: t.setting[x.plan.setting],
    hardness: hardnessText(x.review.hardness),
    reference: { minutes: x.review.rational.minutes, money: x.review.rational.money, cost: x.review.rational.cost },
    missedCause: x.score.notes.some(note => note.code === 'tx.noCure'),
    referencePath,
    rational: t.rationalLine(referencePath.exams.join(', ') || t.rationalNone,
      x.review.rational.minutes, T.common.rub(x.review.rational.money), referencePath.diagnosis),
    idle: x.review.idle.map(e => db.exams[e].name.ru),
    timeline: x.review.timeline.map(v => ({
      exam: v.exam, label: v.exam === 'complaint' ? t.timelineComplaints : db.exams[v.exam].name.ru,
      truth: outOf10(v.truth), chosen: outOf10(v.chosen),
      chosenPct: Math.floor(v.chosen * 100), truthPct: Math.floor(v.truth * 100),
      ...(v.chosen > 0 && v.chosen < 0.01 ? { chosenSmall: true as const } : {}),
      ...(v.truth > 0 && v.truth < 0.01 ? { truthSmall: true as const } : {}),
    })),
  };
}

/** Тот же признак действия на причину, что в observe. Не разыгрываем неделю повторно. */
export function homeEffect(outcome: Pick<Outcome, 'kind' | 'cured'>, effective: boolean, grade: Grade) {
  const t = T.spikes.patient;
  if (outcome.kind === 'unchanged') return t.treatmentResult(grade, effective ? t.noResponse : t.noAction);
  if (outcome.kind === 'improved' || outcome.kind === 'recovered') {
    return t.treatmentResult(grade, outcome.cured ? t.responded : t.byItself);
  }
  return undefined;
}

/** Одно игровое событие может влиять на несколько оценок. Только в разборе закрытого приёма. */
function concerns(key: string, code: ScoreNote['code']) {
  if (key === 'treatment') return code.startsWith('tx.');
  if (key === 'safety') return code.startsWith('safety.') || code.startsWith('measure.')
    || code === 'tx.harmful' || code === 'tx.requireMissing' || code === 'tx.preventMissing' || code === 'tx.beforeTransferMissing';
  if (key === 'defensibility' || key === 'thrift') return code === 'level.lenient';
  return code.startsWith(key + '.');
}

/** Трудность случая в разборе (часть 92): «Случай трудный: по жалобам похоже на 6 болезней; расспроса и осмотра мало …». */
export function hardnessText(h: CaseHardness): string {
  const t = T.spikes.patient;
  return t.hardnessLine(t.hardness[h.level], h.row, h.talk ? t.hardnessTalk : h.solved ? t.hardnessMore : t.hardnessUnsolved);
}

/**
 * Ложные находки в разборе (вопрос 33): обследование показало то, чего нет, — и как часто так бывает без болезни: у N из
 * 100, реже одного — из 1000; осмотр, снимок и ЭКГ, не показанные по жалобам, ошибаются реже (`falseRate`). Ответы на
 * вопросы — не находки: их здесь нет.
 */
export function falseFindings(p: Patient, seen: readonly Observation[]): { finding: string; cause: string }[] {
  const t = T.spikes.patient;
  const present = new Set(p.truth.findings.map(x => x.f));
  const expected = expectedFindings(db, p.complaints);
  const out = new Map<Id, string>();
  for (const o of seen) {
    const exam = db.exams[o.exam];
    const check = exam?.checks.find(k => k.f === o.f);
    if (!o.shown || present.has(o.f) || out.has(o.f) || !check || exam.kind === 'ask') continue;
    const rate = falseRate(exam, o.f, check.spec, expected);
    out.set(o.f, rate >= 50 ? t.causeFalse(Math.round(rate / 100), 100) : t.causeFalse(Math.max(1, Math.round(rate / 10)), 1000));
  }
  return [...out].map(([f, cause]) => ({ finding: db.findings[f].name.ru, cause }));
}

/** Строка срока в разборе: от прихода или (часть 39б) от находки — словами записи. */
function targetLineOf(r: TargetResult): string {
  const target = db.targets[r.id];
  const t = T.spikes.patient;
  return target?.texts.from && target.texts.after
    ? t.targetLine(target.name.ru, r.minutes, r.limit, target.texts.from.ru, target.texts.after.ru)
    : t.targetLine(target?.name.ru ?? r.id, r.minutes, r.limit);
}

export function outcomeText(outcome: Outcome, setting: Setting, female: boolean): string {
  const out = T.spikes.patient.outcome;
  // осложнение обследования при противопоказании (spec 2026-10-chapter-4, часть 50а): что было и чем кончилось
  if (outcome.examHarm) {
    const what = out.examHarm(db.exams[outcome.examHarm.exam]?.name.ru ?? outcome.examHarm.exam);
    if (outcome.kind === 'died') return `${what}. ${out.examHarmDied(outcome.day, female)}`;
    if (outcome.kind === 'transferred') return `${what}. ${out.transferredSevere(female)}`;
    return `${what}. ${outcomeText({ ...outcome, examHarm: undefined }, setting, female)}`;
  }
  // переведённый в сосудистый центр с подъёмом ST (часть 39б): как открыли артерию, и чем кончилось
  if (outcome.rsc) {
    const r = out.rsc;
    const how = `${r[outcome.rsc.by](outcome.rsc.hours)}${outcome.rsc.loss >= 100 ? `; ${r.late}` : ''}`;
    if (outcome.kind === 'died') return `${how}. ${r.died(outcome.day, female)}`;
    return `${outcome.severe ? r.severe(female) : r.transferred(female)}. ${how}`;
  }
  switch (outcome.kind) {
    // острый период позади (часть 41а): у инсульта — с последствиями или без
    case 'recovered': return outcome.settled === 'clear' ? out.settledClear(outcome.day) : outcome.settled === 'residual' ? out.settledResidual(outcome.day) : out.recovered(outcome.day, female);
    case 'improved': return out.improved(female);
    case 'unchanged': return out.unchanged;
    case 'worse':
      if (outcome.returns?.as && outcome.harmBy) return out.worseAfter(outcome.day, lowerFirst(db.conditions[outcome.returns.as]?.name.ru ?? ''), db.treatments[outcome.harmBy]?.name.ru ?? outcome.harmBy);
      return outcome.returns?.as ? out.worseAs(outcome.day, lowerFirst(db.conditions[outcome.returns.as]?.name.ru ?? '')) : out.worse(outcome.day);
    case 'reaction': return outcome.reaction ? out.reaction(db.treatments[outcome.reaction.tx].name.ru, riskName(outcome.reaction.by)) : out.unchanged;
    case 'transferred':
      if (outcome.severe) return out.transferredSevere(female);
      return setting === 'ambulance' ? out.ambulance : setting === 'phthisiatry' ? out.phthisiatry(female) : STAYS.includes(setting) ? out.transferred(female) : out.ward(female);
    // своя палата интенсивной терапии (spec 2026-10-chapter-3, часть 38а) и реанимация (spec 2026-10-chapter-4, часть 47)
    case 'admitted': return setting === 'surgery' ? out.operated : setting === 'icu' ? out.icu : setting === 'ricu' ? out.ricu : setting === 'box' ? out.box : out.admitted;
    case 'died': return out.died(outcome.day, female);
  }
}

/**
 * Условие по скрытому параметру словами: «при тяжёлом течении», «при ишемии кишки». Подпись —
 * по паре «параметр:значение», иначе по значению (тяжесть одна у многих болезней); без подписи
 * значение не показываем — «yes» в статье хуже, чем ничего.
 */
export function whenText(when: Record<string, string[]> | undefined): string | undefined {
  if (!when) return undefined;
  const words = Object.entries(when).flatMap(([name, values]) => {
    // подпись набора значений (часть 41а): гемипарез при инсульте — «при слабости в руке и ноге», а не
    // четыре шаблона выпадений подряд
    const set = values.length > 1 ? T.encyclopedia.when[`${name}:${[...values].sort().join('|')}`] : undefined;
    return set !== undefined ? [set] : values.map(v => T.encyclopedia.when[`${name}:${v}`] ?? T.encyclopedia.when[v]);
  }).filter((w): w is string => w !== undefined);
  // несколько значений (часть 30д): «при инфильтрате, абсцессе и перитоните» — «при» один раз
  return words.length <= 1 ? words[0] : T.encyclopedia.whenList(words);
}

export function noteText(n: ScoreNote): string {
  const t = T.spikes.patient.note;
  const tx = (id: Id) => db.treatments[id].name.ru;
  switch (n.code) {
    case 'tx.harmful': return t.harmful(tx(n.tx));
    case 'tx.notIndicated': return t.notIndicated(tx(n.tx));
    case 'tx.acceptable': return db.treatments[n.tx].kind === 'drug' ? t.acceptable(tx(n.tx)) : t.acceptableTx(tx(n.tx));
    case 'tx.noCure': return t.noCure;
    case 'tx.none': return t.none;
    case 'tx.preHospitalMissing': return t.preHospitalMissing(tx(n.tx));
    case 'tx.preventMissing': return t.preventMissing(tx(n.tx));
    // обязательное при лечении здесь (часть 38б): «обязательно при сатурации ниже 90 %»
    case 'tx.requireMissing': return t.requireMissing(tx(n.tx), whenText(n.when));
    // обязательное и при переводе (часть 39а): «при инфаркте с подъёмом ST в первые 12 часов»
    case 'tx.beforeTransferMissing': return t.beforeTransferMissing(tx(n.tx), whenText(n.when));
    case 'tx.companionMissing': return t.companionMissing(tx(n.tx), tx(n.of));
    // окно закрылось, пока шло обследование (часть 41а): тромболизис при инсульте
    case 'tx.windowMissed': return t.windowMissed(tx(n.tx), n.at);
    case 'setting.under': return t.settingUnder(n.recommended);
    case 'setting.over': return t.settingOver(n.recommended);
    case 'setting.contacts': return t.settingContacts;
    case 'safety.knownViolation': return t.knownViolation(tx(n.tx), riskName(n.by));
    case 'safety.unaskedViolation': return t.unaskedViolation(tx(n.tx), riskName(n.by));
    case 'safety.deniedViolation': return t.deniedViolation(tx(n.tx), riskName(n.by));
    case 'safety.notAsked': return t.notAsked(riskName(n.by));
    // обследование при противопоказании (spec 2026-10-chapter-4, часть 50а): пункция при коме
    case 'safety.examHarmKnown':
    case 'safety.examHarmUnchecked': {
      const by = n.by.map(f => lowerFirst(db.findings[f]?.name.ru ?? f)).join(', ');
      const exam = db.exams[n.exam]?.name.ru ?? n.exam;
      return n.code === 'safety.examHarmKnown' ? t.examHarmKnown(exam, by) : t.examHarmUnchecked(exam, by);
    }
    case 'safety.redFlagIgnored': return t.redFlagIgnored(db.findings[n.f].name.ru);
    case 'safety.redFlagUnchecked': return t.redFlagUnchecked(db.findings[n.f].name.ru);
    case 'thrift.over': return t.thriftOver(n.times);
    case 'level.lenient': return t.lenient;
    case 'triage.under': return t.triageUnder(n.triage, n.news2, n.flag && db.findings[n.flag]?.name.ru);
    case 'triage.over': return t.triageOver(n.triage, n.news2, n.flag && db.findings[n.flag]?.name.ru);
    case 'op.onTime': return t.opOnTime(tx(n.tx), n.hours, n.window, n.onset === true, n.observed === true);
    case 'op.late': return t.opLate(tx(n.tx), n.hours, n.window, n.onset === true, n.observed === true);
    case 'op.complication': return t.opComplication(tx(n.tx));
    case 'op.complicated': return t.opComplicated(db.conditions[n.of]?.complication?.name.ru ?? n.of, n.hours, n.before);
    // первые меры (часть 95): когда дана и — почему была нужна, словами записи меры
    case 'measure.onTime': return `${t.measureOnTime(tx(n.tx), n.minutes)}. ${measureWhy(n.tx)}`;
    case 'measure.late': return `${t.measureLate(tx(n.tx), n.minutes, n.steps)}. ${measureWhy(n.tx)}`;
    case 'measure.missed': return `${t.measureMissed(tx(n.tx), n.steps)}. ${measureWhy(n.tx)}`;
  }
}

/** Почему первая мера была нужна (spec 2026-10-first-measures): текст `why` её записи. */
const measureWhy = (tx: Id) => Object.values(db.measures).find(m => m.tx === tx)?.texts.why.ru ?? '';

/** Вопрос об анамнезе жизни — аллергия, лекарства, болезни родных: все его признаки — из анамнеза (`hx.`). */
export const lifeHistory = (id: Id): boolean => db.exams[id].checks.every(c => c.f.startsWith('hx.'));

/**
 * Обследования по разделам действий карты пациента — те, что ему подходят по полу, возрасту и
 * жалобе: о месячных и беременности мужчину не спрашивают, о травме головы — без травмы головы.
 */
export function examsByAction(patient: Pick<Patient, 'sex' | 'age' | 'complaints'>): Record<'ask' | 'examine' | 'order', Id[]> {
  // по названию; в «Спросить» сначала расспрос о жалобах по системам, потом анамнез жизни
  const byName = (a: Id, b: Id) => (db.exams[a].name.ru < db.exams[b].name.ru ? -1 : 1);
  const history = (id: Id) => (lifeHistory(id) ? 1 : 0);
  const ids = Object.keys(db.exams).filter(id => examFits(db.exams[id], patient)).sort(byName);
  return {
    ask: ids.filter(id => db.exams[id].kind === 'ask').sort((a, b) => history(a) - history(b) || byName(a, b)),
    examine: ids.filter(id => ['physical', 'bedside'].includes(db.exams[id].kind)),
    order: ids.filter(id => ['lab', 'rapid', 'imaging', 'functional'].includes(db.exams[id].kind)),
  };
}

export function examInfo(id: Id): { name: string; minutes: number; cost: number } {
  const e = db.exams[id];
  return { name: e.name.ru, minutes: e.time.procedure + (e.time.report ?? 0) + (e.time.turnaround ?? 0), cost: e.cost };
}

/** «Что это?» о признаке: объяснение и чем его выявляют. */
export function findingInfo(id: Id): TermInfo {
  const f = db.findings[id];
  const by = (db.revealedBy[id] ?? []).map(e => db.exams[e].name.ru);
  return {
    id,
    title: f.name.ru,
    text: [
      ...(f.texts.hint ? [f.texts.hint.ru] : []),
      ...(f.value ? [T.spikes.patient.variable] : []),
    ],
    list: by.length > 0 ? { label: T.spikes.patient.revealedBy, items: by } : undefined,
  };
}

/** «Что это?» об обследовании: как делают, что показывает, какие признаки проверяет. */
export function examTerm(id: Id): TermInfo {
  const e = db.exams[id];
  return {
    id,
    title: e.name.ru,
    text: [e.texts.summary.ru, ...(e.texts.hint ? [e.texts.hint.ru] : [])],
    list: { label: T.spikes.patient.checks, items: e.checks.map(c => db.findings[c.f].name.ru) },
  };
}

/** «Что это?» о лечении. */
export function treatmentTerm(id: Id): TermInfo {
  const x = db.treatments[id];
  return { id, title: x.name.ru, text: [x.texts.hint.ru] };
}

/** «Что это?» о болезни — только общее описание из энциклопедии. */
export function conditionTerm(id: Id): TermInfo {
  const c = db.conditions[id];
  return { id, title: c.name.ru, text: [c.texts.summary.ru] };
}
