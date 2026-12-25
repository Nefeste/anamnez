// Только открытые подсказки на момент обследования. Статья о показателе
// располагается отдельно, чтобы не принимать её за оценку версии.
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { T } from '@/i18n';
import type { ResultGroup } from '@/state/caseView';
import type { MeasurementChange } from '@/state/measurementChanges';
import { Text } from '@/ui/text';
import { makeStyles, space, touch } from '@/ui/theme';

const t = T.choices;
const delta = (move: MeasurementChange['current']) => t.resultMove(T.daily.percent(move.before), T.daily.percent(move.after));

function Change({ change }: { change: MeasurementChange }) {
  const styles = useStyles();
  const { earlier, current } = change;
  return (
    <View testID={`movement-${change.id}`} style={styles.change}>
      <Text style={styles.name}>{change.name}</Text>
      {earlier && <Text testID={`previous-${change.id}`} style={styles.note}>
        {t.previousMove(earlier.at, earlier.label, delta(earlier))}
      </Text>}
      <Text style={styles.value} testID={`shift-${change.id}`}>{t.currentMove(current.at, delta(current))}</Text>
    </View>
  );
}

export function MeasurementPanel({ changes, lead }: { changes: MeasurementChange[]; lead?: ResultGroup['leaderAtResult'] }) {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);
  if (!changes.length) return <Text style={styles.note}>{t.noShift}</Text>;
  return (
    <View style={styles.panel} testID="result-changes">
      <Text style={styles.heading}>{expanded ? t.cardMovement : t.strongestMove}</Text>
      <Change change={changes[0]} />
      {lead && (lead.id !== changes[0].id || lead.tied > 1) && (
        <Text style={styles.note} testID="leader-at-result">
          {lead.tied > 1 ? t.leadingTie(lead.tied, T.daily.percent(lead.estimate)) : t.leadingAt(lead.name, T.daily.percent(lead.estimate))}
        </Text>
      )}
      {expanded && changes.slice(1).map(change => <Change key={change.id} change={change} />)}
      {changes.length > 1 && (
        <Pressable testID="more-changes" accessibilityRole="button" aria-expanded={expanded}
          onPress={() => setExpanded(!expanded)}
          style={({ pressed }) => [styles.toggle, pressed && styles.pressed]}>
          <Text style={styles.heading}>{expanded ? t.fewerMoves : t.otherMoves(changes.length - 1)}</Text>
        </Pressable>
      )}
    </View>
  );
}

const useStyles = makeStyles(t => ({
  panel: { backgroundColor: t.colors.accentSoft, paddingHorizontal: space.m, paddingTop: space.m,
    paddingBottom: space.xs, borderRadius: t.shape.radius, gap: space.xs },
  heading: { fontSize: 14, color: t.colors.accent, fontWeight: '700' },
  change: { gap: space.xs, paddingBottom: space.xs },
  name: { fontSize: 15, lineHeight: 20, fontWeight: '700', color: t.colors.ink },
  note: { fontSize: 14, lineHeight: 19, color: t.colors.ink },
  value: { fontSize: 16, fontWeight: '700', color: t.colors.accent },
  toggle: { minHeight: touch, justifyContent: 'center', borderTopWidth: 1, borderTopColor: t.colors.edge },
  pressed: { opacity: 0.7 },
}));
