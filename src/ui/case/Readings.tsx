import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { T } from '@/i18n';
import { findingInfo, type Line, type TermInfo } from '@/state/caseView';
import { Chip, Chips, P } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space, touch } from '@/ui/theme';
import { lineMark, lineText } from './marks';
import { splitReadings } from './splitReadings';

export function Readings({ id, lines, explain, children }: {
  id: string; lines: readonly Line[]; explain?: (info: TermInfo) => void; children?: ReactNode;
}) {
  const [expanded, show] = useState(false);
  const styles = useStyles();
  const { main, more } = splitReadings(lines);
  const render = (entries: Line[], extra?: ReactNode) => explain ? (
    <Chips>
      {entries.map((r, i) => (
        <Chip key={`${r.f}:${i}`} text={T.choices.measurement(lineText(r))} strong={r.shown} icon={lineMark(r)}
          onPress={() => explain(findingInfo(r.f))} />
      ))}
      {extra}
    </Chips>
  ) : entries.map((entry, i) => <P key={i}>{T.choices.measurement(entry.text)}</P>);
  return (
    <>
      {render(main, children)}
      {more.length > 0 && (
        <>
          <Pressable testID={`thresholds-${id}`} accessibilityRole="button" aria-expanded={expanded}
            style={({ pressed }) => [styles.button, pressed && styles.pressed]} onPress={() => show(!expanded)}>
            <Text style={styles.label}>{expanded ? T.choices.collapse : T.choices.bounds(more.length)}</Text>
          </Pressable>
          {expanded && <View testID={`values-${id}`} style={styles.more}>{render(more)}</View>}
        </>
      )}
    </>
  );
}

const useStyles = makeStyles(t => ({
  button: { minHeight: touch, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: space.s },
  label: { color: t.colors.accent, fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.7 },
  more: { gap: space.s },
}));
