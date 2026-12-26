import { useRef, useState, type ReactNode, type RefObject } from 'react';
import { Pressable, View } from 'react-native';
import { T } from '@/i18n';
import { findingInfo, type Line, type TermInfo } from '@/state/caseView';
import { Chip, Chips, P, type ScreenScroll } from '@/ui/components';
import { Text } from '@/ui/text';
import { RowIcon } from '@/ui/RowIcon';
import { meaningOf } from './guidance';
import { makeStyles, space, touch } from '@/ui/theme';
import { lineMark, lineText } from './marks';
import { splitReadings } from './splitReadings';

export function Readings({ id, lines, explain, children, report, comparison }: {
  comparison?: ReactNode;
  report?: RefObject<ScreenScroll | null>;
  id: string; lines: readonly Line[]; explain?: (info: TermInfo) => void; children?: ReactNode;
}) {
  const [expanded, show] = useState(false);
  const styles = useStyles();
  const { main, more } = splitReadings(lines);
  const [opened, setOpened] = useState<string | undefined>(() => report && main.length === 1 ? main[0].f : undefined);
  const focus = useRef<string | undefined>(undefined);
  const moreTop = useRef(0);
  const t = T.choices;
  // При открытии уведомления один показатель уже развёрнут. Для нескольких
  // справка появляется под выбранным значением, не перекрывая лист ещё раз.
  const render = (entries: Line[], extra?: ReactNode) => report ? entries.map((line, i) => {
    const open = opened === line.f;
    const help = open ? meaningOf(line) : undefined;
    const label = line.shown ? t.flagged : t.notFlagged;
    return (
      <View key={`${line.f}:${i}`} style={styles.reading}
        onLayout={e => {
          if (!open || focus.current !== line.f) return;
          const { y, height } = e.nativeEvent.layout;
          // Соседнее объяснение уже закрылось. Берём положение после
          // перестройки строк и не двигаем видимый целиком ответ.
          requestAnimationFrame(() => {
            if (focus.current !== line.f) return;
            focus.current = undefined;
            report.current?.center(y + (entries === more ? moreTop.current : 0), height, true);
          });
        }}>
        <Pressable testID={`read-${line.f}`} accessibilityRole="button" accessibilityHint={t.meaning}
          aria-expanded={open} onPress={() => {
            focus.current = open ? undefined : line.f;
            setOpened(focus.current);
          }}
          style={({ pressed }) => [styles.value, line.shown && styles.flagged, pressed && styles.pressed]}>
          <RowIcon {...lineMark(line)} size={22} />
          <View style={styles.info}>
            <Text style={styles.number}>{t.measurement(lineText(line))}</Text>
            {!open && <Text style={[styles.caption, line.shown && styles.attention]}>{label}</Text>}
          </View>
          <Text aria-hidden style={styles.symbol}>{open ? '−' : '+'}</Text>
        </Pressable>
        {main.length === 1 && entries === main && comparison}
        {help && (
          <View testID={`meaning-${line.f}`} style={styles.meaning}>
            <Text style={styles.number}>{help.verdict}</Text>
            {help.notes.map((text, j) => <P key={j} muted={j > 0}>{text}</P>)}
          </View>
        )}
      </View>
    );
  }) : explain ? (
    <Chips>
      {entries.map((r, i) => (
        <Chip key={`${r.f}:${i}`} text={T.choices.measurement(lineText(r))} strong={r.shown && !r.conflictingReply} icon={lineMark(r)}
          onPress={() => {
            const info = findingInfo(r.f);
            explain(r.conflictingReply ? { ...info, text: [T.choices.termOnly, ...info.text] } : info);
          }} />
      ))}
      {extra}
    </Chips>
  ) : entries.map((entry, i) => <P key={i}>{T.choices.measurement(entry.text)}</P>);
  return (
    <>
      {main.length !== 1 && comparison}
      {report && main.length > 1 && <P muted>{t.readHint}</P>}
      {render(main, children)}
      {more.length > 0 && (
        <>
          <Pressable testID={`thresholds-${id}`} accessibilityRole="button" aria-expanded={expanded}
            style={({ pressed }) => [styles.button, pressed && styles.pressed]} onPress={() => {
              if (expanded && more.some(line => line.f === opened)) setOpened(undefined);
              show(!expanded);
            }}>
            <Text style={styles.label}>{expanded ? T.choices.collapse : T.choices.bounds(more.length)}</Text>
          </Pressable>
          {expanded && <View testID={`values-${id}`} style={styles.more}
            onLayout={report ? e => { moreTop.current = e.nativeEvent.layout.y; } : undefined}>{render(more)}</View>}
        </>
      )}
    </>
  );
}

const useStyles = makeStyles(t => ({
  reading: { gap: space.s },
  value: { flexDirection: 'row', minHeight: touch, alignItems: 'center', gap: space.s,
    backgroundColor: t.colors.bg, borderRadius: t.shape.radius, padding: space.m },
  flagged: { backgroundColor: t.colors.fresh, borderLeftWidth: 3, borderLeftColor: t.colors.freshLine },
  info: { flex: 1, gap: space.xs },
  number: { color: t.colors.ink, fontSize: 16, lineHeight: 22, fontWeight: '700' },
  caption: { color: t.colors.muted, fontSize: 13 },
  attention: { color: t.colors.red, fontWeight: '600' },
  meaning: { padding: space.s, gap: space.s },
  symbol: { color: t.colors.accent, fontSize: 22, fontWeight: '700' },
  button: { minHeight: touch, justifyContent: 'center', alignSelf: 'flex-start', paddingHorizontal: space.s },
  label: { color: t.colors.accent, fontSize: 14, fontWeight: '700' },
  pressed: { opacity: 0.7 },
  more: { gap: space.s },
}));
