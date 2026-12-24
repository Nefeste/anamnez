// Имена вопросов и спорные фразы приходят из этой беседы, без подсказки скрытого диагноза.
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { T } from '@/i18n';
import type { Line, ResultGroup } from '@/state/caseView';
import { P } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space, touch } from '@/ui/theme';

const t = T.choices;
const origin = ({ exam }: Line) => exam === 'complaint' ? t.byPatient : T.spikes.talk.questions[exam];

export function AnswerNotes({ group, prefix, compact }: { group: ResultGroup; prefix: string; compact?: boolean }) {
  const styles = useStyles();
  const [show, setShow] = useState(false);
  const rows = group.conflict;
  const pairs = group.paired;
  if (!group.unclear) return null;
  const extended = !compact || show;
  return (
    <View style={[styles.block, extended && styles.highlight]} testID={`${prefix}-conflict`}>
      {extended && <Text style={styles.title}>{rows?.length && !group.countedConflict ? t.disputed : t.separateAnswers}</Text>}
      <P testID={`${prefix}-unclear`}>{group.unclear}</P>
      {compact && (
        <Pressable testID={`${prefix}-proof`} accessibilityRole="button" aria-expanded={show} onPress={() => setShow(!show)}
          style={({ pressed }) => [styles.control, pressed && styles.pressed]}>
          <Text style={styles.title}>{show ? t.hideSources : t.sources}</Text>
        </Pressable>
      )}
      {extended && rows?.map((entry, i) => (
        <View key={entry.exam + entry.f} style={styles.lines}>
          {rows[i - 1]?.exam !== entry.exam && <Text style={styles.origin}>{origin(entry)}</Text>}
          <P>{t.quoted(entry.text)}</P>
        </View>
      ))}
      {extended && pairs?.map(({ general, details }) => (
        <View key={general.f} style={styles.block}>
          <View style={styles.lines}>
            <Text style={styles.origin}>{general.exam === group.exam ? t.generalLabel : t.group(origin(general))}</Text>
            <P>{t.no(general.text)}</P>
          </View>
          {details.map((line, i) => (
            <View key={line.f + i} style={styles.lines}>
              <Text style={styles.origin}>{line.exam === group.exam ? t.detailLabel : t.detail(origin(line))}</Text>
              <P>{t.quoted(line.text)}</P>
            </View>
          ))}
        </View>
      ))}
      {extended && <P muted>{rows?.length && !group.countedConflict ? t.same : t.different}</P>}
    </View>
  );
}

const useStyles = makeStyles(t => ({
  block: { gap: space.s },
  lines: { gap: space.xs },
  title: { fontSize: 15, fontWeight: '700', color: t.colors.accent },
  origin: { fontSize: 14, fontWeight: '700', color: t.colors.ink },
  highlight: { padding: space.m, backgroundColor: t.colors.accentSoft, borderRadius: t.shape.radius },
  control: { minHeight: touch, justifyContent: 'center', paddingHorizontal: space.s,
    borderColor: t.colors.edge, borderWidth: 1, borderRadius: t.shape.radius, backgroundColor: t.colors.card },
  pressed: { opacity: 0.7 },
}));
