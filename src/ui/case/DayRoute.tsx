// У адреса карты и решения есть дата. При холодном входе ждём сохранение,
// профиль и подбор пациента. До этого общая карта приёма не монтируется.
import { Redirect, router, Stack, useFocusEffect, useLocalSearchParams, useNavigation } from 'expo-router';
import { type ReactNode, useCallback } from 'react';
import { Pressable } from 'react-native';
import { T } from '@/i18n';
import { dayForVisit, ensureDailyLoaded, openDaily, pickDaily, useOpenedDay } from '@/state/daily';
import { loadProfile } from '@/state/profile';
import { Loading } from '../Loading';
import { Text } from '../text';
import { makeStyles, touch } from '../theme';

export function DayExit({ to = 'days' }: { to?: 'home' | 'patient' | 'days' }) {
  const styles = useStyles();
  const navigation = useNavigation();
  const day = useOpenedDay();
  if (navigation.canGoBack()) return null;
  const label = to === 'home' ? T.daily.backHome : to === 'patient' ? T.daily.backPatient : T.daily.backDays;
  const back = () => {
    if (to === 'patient' && day) router.replace({ pathname: '/daily/patient', params: { day } });
    else router.replace(to === 'home' ? '/' : '/daily');
  };
  return <Stack.Screen options={{ headerLeft: () => (
    <Pressable testID="daily-exit" accessibilityRole="button" accessibilityLabel={label}
      style={({ pressed }) => [styles.return, pressed && styles.pressed]} onPress={back}>
      <Text style={styles.link}>{label}</Text>
    </Pressable>
  ) }} />;
}

export function DayRoute({ page, children }: { page: 'patient' | 'decision' | 'outcome'; children: ReactNode }) {
  const { day } = useLocalSearchParams<{ day?: string }>();
  const opened = useOpenedDay();
  const active = !!day && opened === day;
  const valid = active || dayForVisit(day);
  useFocusEffect(useCallback(() => {
    if (!day || !valid || active || page === 'outcome') return;
    let alive = true;
    let cancel: (() => void) | undefined;
    void Promise.all([ensureDailyLoaded(), loadProfile()]).then(() => {
      if (alive) cancel = pickDaily(day, () => { if (alive) openDaily(day); });
    });
    return () => { alive = false; cancel?.(); };
  }, [active, day, valid, page]));

  // В профиле хранится только оценка закрытого дня. Из неё нельзя восстановить полный разбор.
  if (!valid || (page === 'outcome' && !active)) return <Redirect href="/daily" />;
  if (!active) return <Loading caption={T.daily.picking} />;
  return (
    <>
      <DayExit to={page === 'decision' ? 'patient' : 'days'} />
      {children}
    </>
  );
}

const useStyles = makeStyles(t => ({
  return: { minWidth: touch, minHeight: touch, justifyContent: 'center', paddingHorizontal: 8 },
  pressed: { opacity: 0.65 },
  link: { fontSize: 15, fontWeight: '700', color: t.colors.accent },
}));
