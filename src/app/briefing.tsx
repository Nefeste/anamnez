import { router, Stack } from 'expo-router';
import { Pressable, View } from 'react-native';
import { T } from '@/i18n';
import { type Activity, beginPractice, finishPart, freshBriefing, sequence } from '@/state/briefing';
import { useBriefing } from '@/state/briefingSession';
import { Card, H, P, Screen } from '@/ui/components';
import { RoundButton, RoundControls } from '@/ui/rounds/RoundButton';
import { Text } from '@/ui/text';
import { makeStyles, space, touch, useTheme } from '@/ui/theme';
import { Icon } from '@/ui/Icon';
import { Loading } from '@/ui/Loading';
import { FindInFilm } from '@/ui/rounds/FindInFilm';
import { Interview } from '@/ui/rounds/Interview';
import { Lab, previewLab, labResult } from '@/ui/rounds/Lab';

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
              onPress={() => change(run, freshBriefing(nextNumber))} />
            <RoundButton testID="briefing-back" kind="plain" title={t.back} onPress={leaveBriefing} />
          </>
        }>
          <View testID="briefing-result" style={styles.results}>
            <H>{t.solved(results.filter(x => x).length)}</H>
            {results.some(score => !score) && (
              <P muted>{results.some((score, i) => !score && !run.corrected.includes(i)) ? t.fixOne : t.retryInfo}</P>
            )}
            {order.map((activity, i) => (
              <Card key={activity} testID={`summary-${activity}`}>
                <View style={styles.row}>
                  <Text style={[styles.stamp, results[i] === true && styles.won]}>{results[i] ? '✓' : i + 1}</Text>
                  <View style={styles.text}>
                    <Text style={styles.title}>{t.stages[activity]}</Text>
                    <P muted>{results[i] === null ? t.skipped : !results[i] ? t.missed
                      : activity === 'lab' && run.programme === 'course' ? labResult(number, !!run.planShown) : t.won}</P>
                  </View>
                </View>
                {run.corrected.includes(i)
                  ? <Text style={styles.corrected}>{activity === 'interview' ? t.secondPlan : t.corrected}</Text>
                  : !results[i] && (
                    <RoundButton testID={`practice-${activity}`} title={t.repeat[activity]} kind="plain" hint={t.tips[activity]}
                      onPress={() => change(run, beginPractice(run, i))} />
                  )}
              </Card>
            ))}
          </View>
        </Screen>
      )}
    </RoundControls>
  );
}

const useStyles = makeStyles(t => ({
  results: { gap: space.s },
  home: { minHeight: touch, minWidth: touch, justifyContent: 'center', alignItems: 'center' },
  leave: { minHeight: touch, minWidth: touch, justifyContent: 'center', paddingHorizontal: space.s },
  exit: { fontSize: 15, fontWeight: '700', color: t.colors.accent },
  pressed: { opacity: 0.65 },
  text: { flex: 1 },
  title: { color: t.colors.ink, fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  stamp: {
    fontSize: 18, fontWeight: '700', textAlign: 'center', width: 36, lineHeight: 34,
    borderWidth: 1, borderRadius: t.shape.radius, color: t.colors.accent, borderColor: t.colors.accent,
  },
  won: { color: t.colors.green, borderColor: t.colors.green },
  corrected: { fontWeight: '700', color: t.colors.green, fontSize: 15 },
}));
