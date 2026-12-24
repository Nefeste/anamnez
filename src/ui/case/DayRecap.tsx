// Сравнение игровых попыток. Сводка живёт в памяти, запись в профиле остаётся первой.
import { useRef } from 'react';
import { View } from 'react-native';
import { T } from '@/i18n';
import { attemptOf, openDay } from '@/state/daily';
import type { AttemptSummary, VisitView } from '@/state/caseView';
import { Button, Card, H, P } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';
import { replayDay } from './daily';

const t = T.daily;

function Row({ title, entry, fresh }: { title: string; entry: AttemptSummary; fresh?: boolean }) {
  const styles = useStyles();
  return (
    <View style={[styles.row, fresh && styles.new]} testID={fresh ? 'attempt-now' : 'attempt-then'}>
      <Text style={styles.top}>{t.attempt(title, entry.overall, t.verdict[entry.verdict])}</Text>
      <Text style={styles.details}>{t.resources(entry.minutes, T.common.rub(entry.money))}</Text>
      <Text style={styles.details}>{t.evidence(entry.support, entry.confidence)}</Text>
    </View>
  );
}

export function DayRecap({ view }: { view: VisitView }) {
  const previous = view.previousVisit;
  const current = attemptOf(view);
  const repeating = useRef(false);
  if (!current) return null;
  const tryAgain = () => {
    if (repeating.current) return;
    repeating.current = true;
    replayDay(openDay(), view.portrait.key);
  };
  const hint = current.verdict !== 'correct' ? t.betterDiagnosis
    : current.support === 'A' ? t.leaner : t.stronger;
  return (
    <Card testID="day-recap">
      <H>{previous ? t.compare : t.attemptTitle}</H>
      {previous && <Row title={t.previous} entry={previous} />}
      <Row title={t.now} entry={current} fresh />
      <P>{hint}</P>
      <Button testID="daily-replay" kind="plain" title={t.replay} hint={t.replayHint} onPress={tryAgain} />
    </Card>
  );
}

const useStyles = makeStyles(t => ({
  row: { backgroundColor: t.colors.bg, borderRadius: t.shape.radius, padding: space.m, gap: space.xs },
  new: { borderLeftWidth: 4, borderLeftColor: t.colors.accent, backgroundColor: t.colors.accentSoft },
  top: { fontSize: 16, fontWeight: '700', color: t.colors.ink },
  details: { fontSize: 15, color: t.colors.ink },
}));
