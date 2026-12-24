// Сравнение игровых попыток. Сводка живёт в памяти, запись в профиле остаётся первой.
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { T } from '@/i18n';
import { attemptOf, openDay } from '@/state/daily';
import type { AttemptSummary, VisitView } from '@/state/caseView';
import { type Aim, availableAims, checkAim, pastTarget, targetOf } from '@/state/replay';
import { Button, Card, H, P, Tabs } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';
import { replayDay } from './daily';

const t = T.daily;

function change(a: AttemptSummary, b: AttemptSummary) {
  const dt = b.minutes - a.minutes, dm = b.money - a.money;
  return [
    dt > 0 ? t.moreThan(dt) : dt < 0 ? t.faster(-dt) : undefined,
    dm > 0 ? t.extra(T.common.rub(dm)) : dm < 0 ? t.saved(T.common.rub(-dm)) : undefined,
  ].filter(Boolean).join(' · ');
}

function Row({ title, entry, fresh }: { title: string; entry: AttemptSummary; fresh?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.row, fresh && styles.new]} testID={fresh ? 'attempt-now' : 'attempt-then'}>
      <Text style={styles.top}>{t.attempt(title, entry.overall, t.verdict[entry.verdict])}</Text>
      <Text style={styles.details}>{t.resources(entry.minutes, T.common.rub(entry.money))}</Text>
      <Text style={styles.details}>{t.evidence(entry.support, entry.confidence, entry.underOne)}</Text>
    </View>
  );
}

export function DayRecap({ view, explain }: { view: VisitView; explain?: () => void }) {
  const styles = useStyles();
  const previous = view.previousVisit;
  const current = attemptOf(view);
  const repeating = useRef(false);
  const [selected, select] = useState<Aim>();
  if (!current) return null;
  const goals = view.legacyDay ? [] : availableAims(current);
  const goal = selected && goals.includes(selected)
    ? selected
    : current.support === 'A' && goals.includes('time') ? 'time' : goals[0];
  const previousGoal = view.replayAim;
  const result = previous && previousGoal && checkAim(previousGoal, previous, current);
  const diff = previous && change(previous, current);
  const tryAgain = () => {
    if (repeating.current) return;
    repeating.current = true;
    replayDay(openDay(), view.portrait.key, goal);
  };
  return (
    <Card testID="day-recap">
      <H>{previous ? t.compare : t.attemptTitle}</H>
      {previous && <Row title={t.previous} entry={previous} />}
      <Row title={t.now} entry={current} fresh />
      {!!diff && <P testID="attempt-change">{diff}</P>}
      {previous && previousGoal && result && (
        <View style={styles.report}>
          <P testID="goal-previous">{pastTarget(previousGoal, previous)}</P>
          <Text style={styles.goal} testID="goal-result">{t.result[result]}</Text>
          {previousGoal === 'support' && <P muted testID="goal-grade">{t.markRule(T.spikes.patient.supportRule[current.support])}</P>}
        </View>
      )}
      {previous && result === 'quality' && (
        <P testID="goal-quality">{t.qualityChange(previous.treatment, current.treatment, previous.safety, current.safety)}</P>
      )}
      {view.legacyDay && <P testID="prior-day">{t.priorDay}</P>}
      {goal && (
        <>
          <Text style={styles.top} testID="goal-next">{t.pickGoal}</Text>
          {goals.length > 1 && <Tabs<Aim> items={goals.map(key => ({ key, title: t.goals[key] }))}
            testPrefix="goal" value={goal} onChange={select} />}
          <P testID="goal-target">{targetOf(goal, current)}</P>
          {goal === 'diagnosis' && view.correctHypothesis && explain && (
            <Button testID="goal-diagnosis" kind="plain" title={T.review.correctGoal} onPress={explain} />
          )}
          {goal === 'support' && explain && (
            <Button testID="goal-evidence" kind="plain" title={T.review.review} onPress={explain} />
          )}
          <P muted>{t.goalRule}</P>
        </>
      )}
      <Button testID="daily-replay" kind="plain" title={t.replay} hint={t.replayHint} onPress={tryAgain} />
    </Card>
  );
}

const useStyles = makeStyles(t => ({
  row: { backgroundColor: t.colors.bg, borderRadius: t.shape.radius, padding: space.m, gap: space.xs },
  new: { borderLeftWidth: 4, borderLeftColor: t.colors.accent, backgroundColor: t.colors.accentSoft },
  report: { gap: space.xs, paddingBottom: space.m, borderBottomWidth: 1, borderBottomColor: t.colors.edge },
  goal: { fontSize: 16, fontWeight: '700', color: t.colors.accent },
  top: { fontSize: 16, fontWeight: '700', color: t.colors.ink },
  details: { fontSize: 15, color: t.colors.ink },
}));
