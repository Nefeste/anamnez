// Действия «Случая дня» для общих экранов приёма: один пациент дня; после итога — к списку дней.
import { router } from 'expo-router';
import type { Aim } from '@/state/replay';
import { T } from '@/i18n';
import { dailyPlay, dailyView, openDaily, openDay } from '@/state/daily';
import { clearVisitControls } from './PatientCard';
import type { CaseActions, FooterAction } from './actions';

// шаги записываются: «Назад» с приёма и снова в тот же день — то же место (0.6.3)
export const dailyActions: CaseActions = {
  ...dailyPlay,
  get routes(): CaseActions['routes'] {
    const params = { day: openDay() };
    return { decision: { pathname: '/daily/decision', params }, outcome: { pathname: '/daily/outcome', params } };
  },
};

/** К списку дней: всё, что открыто поверх него, закрывается. */
export function dailyBack(): FooterAction {
  return { title: T.daily.toList, testID: 'daily-to-list', run: () => router.dismissTo('/daily') };
}

/** Только завершённый день. Повторное касание не может очистить уже начатый приём. */
export function replayDay(day: string, key: number, aim?: Aim) {
  if (day !== openDay() || !dailyView().decision || key !== dailyView().portrait.key) return;
  clearVisitControls(key);
  openDaily(day, aim);
  router.dismissTo({ pathname: '/daily/patient', params: { day } });
}
