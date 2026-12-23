import { router, Stack } from 'expo-router';
import { T } from '@/i18n';
import { type Activity, finishPart, freshBriefing, sequence } from '@/state/briefing';
import { useBriefing } from '@/state/briefingSession';
import { Button, Card, H, P, Screen } from '@/ui/components';
import { Loading } from '@/ui/Loading';
import { FindInFilm } from '@/ui/rounds/FindInFilm';
import { Interview } from '@/ui/rounds/Interview';
import { Lab } from '@/ui/rounds/Lab';

const t = T.briefing;

export default function Briefing() {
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
          <Card testID="briefing-result">
            <H>{t.solved(results.filter(x => x).length)}</H>
            {order.map((activity, i) => (
              <P key={activity}>{`${t.stages[activity]} · ${results[i] === null ? t.skipped : results[i] ? t.won : t.missed}`}</P>
            ))}
          </Card>
          <P muted>{t.retryInfo}</P>
        </Screen>
      )}
    </>
  );
}
