// Небольшая задача игрока на повтор. Не влияет на симуляцию и зачёт первой попытки.
import { T } from '@/i18n';
import type { AttemptSummary, CareSummary, Decision, ModelEstimate, VisitView } from './caseView';

export type AimTab = 'diagnosis' | 'support' | 'time' | 'money';
export type Aim = AimTab | 'grade';

// Тот же шаг, что и в оценке обоснованности в med/score.ts.
// В зачёте используем уже поставленную букву, без повторного округления.
const next = { D: { grade: 'C', minimum: 25 }, C: { grade: 'B', minimum: 50 }, B: { grade: 'A', minimum: 75 } } as const;

/** Предварительные доводы. Общий итог и правильность диагноза здесь неизвестны. */
export function estimateText(value: ModelEstimate) {
  const pct = value.confidence;
  const mark = pct >= next.B.minimum ? 'A' : pct >= next.C.minimum ? 'B' : pct >= next.D.minimum ? 'C' : 'D';
  return T.daily.prediction(T.daily.percent(value), mark);
}

export function nextGrade(old: AttemptSummary) {
  return old.verdict === 'correct' && old.support !== 'A' ? next[old.support] : undefined;
}

/** Уверенность на экране округляется вниз. На 24, 49 и 74 % ещё
 * один целый пункт и следующая буква дают одно условие. */
export function supportAim(entry: AttemptSummary, challenge: boolean) {
  const step = nextGrade(entry);
  const separate = !!step && step.minimum > entry.confidence + 1;
  const aim: Aim = step && (challenge || !separate) ? 'grade' : 'support';
  return { aim, separate };
}

export function canChooseAim(old: AttemptSummary, aim: Aim) {
  return aim === 'grade' ? !!nextGrade(old) : availableAims(old).includes(aim);
}

export function availableAims(old: AttemptSummary): AimTab[] {
  if (old.verdict !== 'correct') return ['diagnosis'];
  const aims: AimTab[] = [];
  if (old.confidence < 100) aims.push('support');
  if (old.minutes > 0) aims.push('time');
  if (old.money > 0) aims.push('money');
  return aims;
}

// На повторе игрок знает ответ. Экономия за счёт догадки не должна
// приносить зачёт цели. При исходной D нужен хотя бы один балл за доводы.
function requiredSupport(old: AttemptSummary) {
  return old.support === 'A' ? next.B : old.support === 'B' ? next.C : next.D;
}

function withSupport(text: string, old: AttemptSummary) {
  const { grade, minimum } = requiredSupport(old);
  return T.daily.withSupport(text, grade, minimum);
}

export function checkAim(goal: Aim, old: AttemptSummary, current: AttemptSummary) {
  if (current.verdict !== 'correct') return 'diagnosis';
  if (current.treatment > old.treatment || current.safety > old.safety || current.safety === 'D') return 'quality';
  if (goal === 'diagnosis') return 'met';
  if (goal === 'grade') return nextGrade(old) && current.support < old.support ? 'met' : 'missed';
  const improved = goal === 'support' ? current.confidence > old.confidence
    : goal === 'money' ? current.money < old.money : current.minutes < old.minutes;
  if (!improved) return 'missed';
  if ((goal === 'time' || goal === 'money') && current.support > requiredSupport(old).grade) return 'evidence';
  return 'met';
}

export function targetOf(aim: Aim, entry: AttemptSummary, progress?: Pick<VisitView, 'minutesSpent' | 'money'>) {
  if (aim === 'grade') {
    const step = nextGrade(entry);
    return step ? T.daily.gradeTarget(step.grade, step.minimum) : T.daily.target.support(entry.confidence);
  }
  if (progress && aim === 'time' && progress.minutesSpent >= entry.minutes) return T.daily.timeSpent(progress.minutesSpent);
  if (progress && aim === 'money' && progress.money >= entry.money) return T.daily.moneySpent(progress.money);
  const t = T.daily.target;
  if (aim === 'money') return withSupport(t.money(entry.money), entry);
  if (aim === 'time') return withSupport(t.time(entry.minutes), entry);
  return aim === 'support' ? t.support(entry.confidence) : t.diagnosis();
}

/** Завершённая попытка сравнивается с выбранным тогда ориентиром. */
export function pastTarget(aim: Aim, entry: AttemptSummary) {
  const t = T.daily.objective;
  if (aim === 'grade') {
    const step = nextGrade(entry);
    return step ? T.daily.gradePast(step.grade, step.minimum) : t.support(entry.confidence);
  }
  if (aim === 'money') return withSupport(t.money(T.common.rub(entry.money)), entry);
  if (aim === 'time') return withSupport(t.time(entry.minutes), entry);
  if (aim === 'support') return t.support(entry.confidence);
  return t.diagnosis();
}

export function costChange(a: AttemptSummary, b: AttemptSummary) {
  const t = T.daily;
  const dt = b.minutes - a.minutes, dm = b.money - a.money;
  return [
    dt > 0 ? t.moreThan(dt) : dt < 0 ? t.faster(-dt) : undefined,
    dm > 0 ? t.extra(T.common.rub(dm)) : dm < 0 ? t.saved(T.common.rub(-dm)) : undefined,
  ].filter(Boolean).join(' · ');
}

export function careChange(before: CareSummary, now: Pick<Decision, 'plan' | 'settingName'>) {
  const plan = now.plan.map(item => item.name);
  const added = plan.filter(name => !before.plan.includes(name));
  const removed = before.plan.filter(name => !plan.includes(name));
  return { added, removed, moved: before.setting !== now.settingName };
}
