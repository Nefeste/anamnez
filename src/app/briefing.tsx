import { router, Stack } from 'expo-router';
import { Pressable } from 'react-native';
import { T } from '@/i18n';
import { type Activity, advanceBriefing, beginPractice, finishPart, sequence } from '@/state/briefing';
import { useBriefing } from '@/state/briefingSession';
import { P, Screen } from '@/ui/components';
import { RoundButton, RoundControls } from '@/ui/rounds/RoundButton';
import { Text } from '@/ui/text';
import { makeStyles, space, touch, useTheme } from '@/ui/theme';
import { Icon } from '@/ui/Icon';
import { Loading } from '@/ui/Loading';
import { FindInFilm } from '@/ui/rounds/FindInFilm';
import { Interview } from '@/ui/rounds/Interview';
import { BriefingRecap } from '@/ui/rounds/BriefingRecap';
import { Lab, previewLab } from '@/ui/rounds/Lab';

const t = T.briefing;
const arrow = { stroke: ['M20 12H4M11 5L4 12L11 19'] };

// В браузере при обновлении /briefing стек начинается прямо с этой страницы.
// Из обычной партии возвращаемся к исходному экрану, в том числе к «Быстрой игре».
function leaveBriefing() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export default function Briefing() {
  const styles = useStyles();
  const theme = useTheme();
  const { value: run, change, unsaved } = useBriefing();
  if (!run) return <Loading />;
  const { number, results } = run;
  const order = sequence(number);
  const index = run.practice ?? results.length;
  const practice = run.practice !== undefined;
  const part: Activity | undefined = order[index];
  const answered = part === 'lab' ? run.lab.checked : part === 'film' ? !!run.film.answer : run.talk.guess !== undefined;
  const nextLabel = practice || index >= order.length - 1 ? t.final : t.proceed[order[index + 1]];
  const next = (score?: boolean, mastered?: boolean) => change(run, finishPart(run, score, mastered));
  const nextNumber = (number + 1) % 1_000_000;
  const props = { number, next, nextLabel };
  return (
    <RoundControls>
      <Stack.Screen options={{
        title: practice ? t.trainingTitle : part ? t.stage(index + 1, t.stages[part]) : t.report(number + 1),
        ...(!router.canGoBack() ? {
          headerLeft: () => (
            <Pressable testID="briefing-home" accessibilityRole="button" accessibilityLabel={t.back}
              onPress={leaveBriefing} style={({ pressed }) => [styles.home, pressed && styles.pressed]}>
              <Icon shape={arrow} color={theme.colors.ink} />
            </Pressable>
          ),
        } : {}),
        headerRight: practice && !answered ? () => (
          <Pressable testID="practice-leave" accessibilityRole="button" onPress={() => next()}
            style={({ pressed }) => [styles.leave, pressed && styles.pressed]}>
            <Text style={styles.exit}>{t.leave}</Text>
          </Pressable>
        ) : undefined,
      }} />
      {unsaved && <P testID="briefing-unsaved">{t.unsaved}</P>}
      {part === 'interview' && (
        <Interview {...props} course={run.programme === 'course'} deck={run.deck} practice={practice} attempt={run.talk} setAttempt={talk => change(run, { ...run, talk })} />
      )}
      {part === 'film' && <FindInFilm {...props} programme={run.programme} step={run.film} update={film => change(run, { ...run, film })} />}
      {part === 'lab' && <Lab {...props} programme={run.programme} step={run.lab} practice={practice}
        calculated={!!run.planShown} calculate={() => change(run, { ...run, planShown: true })} update={lab => change(run, { ...run, lab })} />}
      {!part && (
        <Screen footer={
          <>
            <RoundButton testID="briefing-again" title={t.again} hint={previewLab(nextNumber, t.stages[sequence(nextNumber)[0]])}
              onPress={() => change(run, advanceBriefing(run))} />
            <RoundButton testID="briefing-back" kind="plain" title={t.back} onPress={leaveBriefing} />
          </>
        }>
          <BriefingRecap run={run} repeat={i => change(run, beginPractice(run, i))} />
        </Screen>
      )}
    </RoundControls>
  );
}

const useStyles = makeStyles(t => ({
  home: { minHeight: touch, minWidth: touch, justifyContent: 'center', alignItems: 'center' },
  leave: { minHeight: touch, minWidth: touch, justifyContent: 'center', paddingHorizontal: space.s },
  exit: { fontSize: 15, fontWeight: '700', color: t.colors.accent },
  pressed: { opacity: 0.65 },
}));
