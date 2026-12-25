// Действия «Случая дня» для общих экранов приёма: один пациент дня; после итога — к списку дней.
import { router, useNavigation } from 'expo-router';
import type { NavigationProp, ParamListBase } from 'expo-router/react-navigation';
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
export function useDailyBack(): FooterAction {
  const navigation = useNavigation<NavigationProp<ParamListBase>>();
  const run = () => {
    // После перезапуска на приёме календаря под ним нет. Замена одного
    // итога оставила бы «Назад» к закрытой карте. Начинаем со списка дней.
    const first = navigation.getState()?.routes[0]?.name;
    if (first === 'daily/patient' || first === 'daily/decision') {
      navigation.reset({ index: 0, routes: [{ name: 'daily/index' }] });
    } else router.dismissTo('/daily');
  };
  return { title: T.daily.toList, testID: 'daily-to-list', run };
}

/** Только завершённый день. Повторное касание не может очистить уже начатый приём. */
export function replayDay(day: string, key: number, aim?: Aim) {
  if (day !== openDay() || !dailyView().decision || key !== dailyView().portrait.key) return;
  clearVisitControls(key);
  openDaily(day, aim);
  router.dismissTo({ pathname: '/daily/patient', params: { day } });
}
