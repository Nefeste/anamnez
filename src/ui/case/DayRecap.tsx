// Сравнение игровых попыток. Сводка живёт в памяти, запись в профиле остаётся первой.
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { T } from '@/i18n';
import { attemptOf, openDay } from '@/state/daily';
import type { AttemptSummary, VisitView } from '@/state/caseView';
import { type AimTab, availableAims, careChange, checkAim, costChange, pastTarget, supportAim, targetOf } from '@/state/replay';
import { Button, Card, H, P, Tabs } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';
import { CheckRow } from './FormRow';
import { replayDay } from './daily';

const t = T.daily;

/** Рядом с расходами видны назначения и фактический исход каждой партии.
 * Из двух наблюдений нельзя выводить причину различия. */
function CareComparison({ view }: { view: VisitView }) {
  const styles = useStyles();
  const before = view.previousCare;
  const now = view.decision;
  if (!before || !now) return null;
  const { added, removed, moved } = careChange(before, now);
  return (
    <View style={styles.report} testID="care-compare">
      <Text style={styles.top}>{t.afterVisit} · {t.setting(now.settingName, moved ? before.setting : undefined)}</Text>
      {added.length > 0 && <Text style={styles.goal} testID="care-add">{t.extraCare(added.join(', '))}</Text>}
      {removed.length > 0 && <Text style={styles.goal} testID="care-drop">{t.droppedCare(removed.join(', '))}</Text>}
      {!added.length && !removed.length && <Text style={styles.goal} testID="care-same">{now.plan.length ? t.sameCare : t.noCare}</Text>}
      <Text style={styles.details} testID="care-then">{t.outcomeOf(t.previous, before.outcome)}</Text>
      <Text style={styles.details} testID="care-now">{t.outcomeOf(t.now, now.outcome)}</Text>
    </View>
  );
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
  const [selected, select] = useState<AimTab>();
  const [challenge, setChallenge] = useState(false);
  if (!current) return null;
  const goals = view.legacyDay ? [] : availableAims(current);
  const goal = selected && goals.includes(selected)
    ? selected
    : current.support === 'A' && goals.includes('time') ? 'time' : goals[0];
  const support = supportAim(current, challenge);
  const aim = goal === 'support' ? support.aim : goal;
  const previousGoal = view.replayAim;
  const result = previous && previousGoal && checkAim(previousGoal, previous, current);
  const diff = previous && costChange(previous, current);
  const tryAgain = () => {
    if (repeating.current) return;
    repeating.current = true;
    replayDay(openDay(), view.portrait.key, aim);
  };
  return (
    <Card testID="day-recap">
      <H>{previous ? t.compare : t.attemptTitle}</H>
      {previous && <Row title={t.previous} entry={previous} />}
      <Row title={t.now} entry={current} fresh />
      {!!diff && <P testID="attempt-change">{diff}</P>}
      {previous && <CareComparison view={view} />}
      {previous && previousGoal && result && (
        <View style={styles.report}>
          <P testID="goal-previous">{pastTarget(previousGoal, previous)}</P>
          <Text style={[styles.goal, result === 'met' ? styles.achieved : styles.unmet]} testID="goal-result">{t.result[result]}</Text>
          {(previousGoal === 'support' || previousGoal === 'grade') && <P muted testID="goal-grade">{t.markRule(T.spikes.patient.supportRule[current.support])}</P>}
        </View>
      )}
      {previous && result === 'quality' && (
        <P testID="goal-quality">{t.qualityChange(previous.treatment, current.treatment, previous.safety, current.safety)}</P>
      )}
      {view.legacyDay && <P testID="prior-day">{t.priorDay}</P>}
      {goal && (
        <>
          <Text style={styles.top} testID="goal-next">{t.pickGoal}</Text>
          {goals.length > 1 && <Tabs<AimTab> items={goals.map(key => ({ key, title: t.goals[key] }))}
            testPrefix="goal" value={goal} onChange={select} />}
          {goal === 'support' && support.separate ? (
            <View accessibilityRole="radiogroup" style={styles.aims}>
              <CheckRow radio testID="goal-more-choice" titleTestID={!challenge ? 'goal-target' : undefined}
                title={targetOf('support', current)} on={!challenge} onPress={() => setChallenge(false)} />
              <CheckRow radio testID="goal-grade-choice" titleTestID={challenge ? 'goal-target' : undefined}
                title={targetOf('grade', current)} on={challenge} onPress={() => setChallenge(true)} />
            </View>
          ) : <P testID="goal-target">{targetOf(aim, current)}</P>}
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
  aims: { gap: space.s },
  row: { backgroundColor: t.colors.bg, borderRadius: t.shape.radius, padding: space.m, gap: space.xs },
  new: { borderLeftWidth: 4, borderLeftColor: t.colors.accent, backgroundColor: t.colors.accentSoft },
  report: { gap: space.xs, paddingBottom: space.m, borderBottomWidth: 1, borderBottomColor: t.colors.edge },
  goal: { fontSize: 16, fontWeight: '700', color: t.colors.accent },
  achieved: { color: t.colors.green },
  unmet: { color: t.colors.yellowText },
  top: { fontSize: 16, fontWeight: '700', color: t.colors.ink },
  details: { fontSize: 15, color: t.colors.ink },
}));
