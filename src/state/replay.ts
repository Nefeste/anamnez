// Небольшая задача игрока на повтор. Не влияет на симуляцию и зачёт первой попытки.
import { T } from '@/i18n';
import type { AttemptSummary, VisitView } from './caseView';

export type Aim = 'diagnosis' | 'support' | 'time' | 'money';

export function availableAims(old: AttemptSummary): Aim[] {
  if (old.verdict !== 'correct') return ['diagnosis'];
  const aims: Aim[] = [];
  if (old.confidence < 100) aims.push('support');
  if (old.minutes > 0) aims.push('time');
  if (old.money > 0) aims.push('money');
  return aims;
}

export function checkAim(goal: Aim, old: AttemptSummary, current: AttemptSummary) {
  if (current.verdict !== 'correct') return 'diagnosis';
  if (current.treatment > old.treatment || current.safety > old.safety || current.safety === 'D') return 'quality';
  if (goal === 'diagnosis') return 'met';
  const improved = goal === 'support' ? current.confidence > old.confidence
    : goal === 'money' ? current.money < old.money : current.minutes < old.minutes;
  return improved ? 'met' : 'missed';
}

export function targetOf(aim: Aim, entry: AttemptSummary, progress?: Pick<VisitView, 'minutesSpent' | 'money'>) {
  if (progress && aim === 'time' && progress.minutesSpent >= entry.minutes) return T.daily.timeSpent(progress.minutesSpent);
  if (progress && aim === 'money' && progress.money >= entry.money) return T.daily.moneySpent(progress.money);
  return T.daily.target[aim](aim === 'money' ? entry.money : aim === 'time' ? entry.minutes : entry.confidence);
}

/** Завершённая попытка сравнивается с выбранным тогда ориентиром. */
export function pastTarget(aim: Aim, entry: AttemptSummary) {
  const t = T.daily.objective;
  if (aim === 'money') return t.money(T.common.rub(entry.money));
  if (aim === 'time') return t.time(entry.minutes);
  if (aim === 'support') return t.support(entry.confidence);
  return t.diagnosis();
}
