import { router, Stack } from 'expo-router';
import { View } from 'react-native';
import { T } from '@/i18n';
import { type Activity, finishPart, freshBriefing, sequence } from '@/state/briefing';
import { useBriefing } from '@/state/briefingSession';
import { Button, Card, H, P, Screen } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';
import { Loading } from '@/ui/Loading';
import { FindInFilm } from '@/ui/rounds/FindInFilm';
import { Interview } from '@/ui/rounds/Interview';
import { Lab } from '@/ui/rounds/Lab';

const t = T.briefing;

export default function Briefing() {
  const styles = useStyles();
  const { value: run, change, unsaved } = useBriefing();
  if (!run) return <Loading />;
  const { number, results } = run;
  const order = sequence(number);
  const index = results.length;
  const part: Activity | undefined = order[index];
  const nextLabel = index === order.length - 1 ? t.final : t.proceed[order[index + 1]];
  const next = (score?: boolean) => change(run, finishPart(run, score));
  const nextNumber = (number + 1) % 1_000_000;
  const props = { number, next, nextLabel };
  return (
    <>
      <Stack.Screen options={{ title: part ? t.stage(index + 1, t.stages[part]) : t.report(number + 1) }} />
      {unsaved && <P testID="briefing-unsaved">{t.unsaved}</P>}
      {part === 'interview' && <Interview {...props} attempt={run.talk} setAttempt={talk => change(run, { ...run, talk })} />}
      {part === 'film' && <FindInFilm {...props} step={run.film} update={film => change(run, { ...run, film })} />}
      {part === 'lab' && <Lab {...props} step={run.lab} update={lab => change(run, { ...run, lab })} />}
      {!part && (
        <Screen footer={
          <>
            <Button testID="briefing-again" title={t.again} hint={t.nextHint(t.stages[sequence(nextNumber)[0]])}
              onPress={() => change(run, freshBriefing(nextNumber))} />
            <Button testID="briefing-back" kind="plain" title={t.back} onPress={() => router.back()} />
          </>
        }>
          <View testID="briefing-result" style={styles.results}>
            <H>{t.solved(results.filter(x => x).length)}</H>
            <P muted>{t.retryInfo}</P>
            {order.map((activity, i) => (
              <Card key={activity}>
                <View style={styles.row}>
                  <Text style={[styles.stamp, results[i] && styles.won]}>{results[i] ? '✓' : i + 1}</Text>
                  <View style={styles.text}>
                    <Text style={styles.title}>{t.stages[activity]}</Text>
                    <P muted>{results[i] === null ? t.skipped : results[i] ? t.won : t.missed}</P>
                  </View>
                </View>
                {!results[i] && <P>{t.tips[activity]}</P>}
              </Card>
            ))}
          </View>
        </Screen>
      )}
    </>
  );
}

const useStyles = makeStyles(t => ({
  results: { gap: space.s },
  text: { flex: 1 },
  title: { color: t.colors.ink, fontSize: 16, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  stamp: {
    fontSize: 18, fontWeight: '700', textAlign: 'center', width: 36, lineHeight: 34,
    borderWidth: 1, borderRadius: t.shape.radius, color: t.colors.accent, borderColor: t.colors.accent,
  },
  won: { color: t.colors.green, borderColor: t.colors.green },
}));
