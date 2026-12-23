// Полоса не выбирает диагноз и не двигает часы. Только явное нажатие на вопрос
// делает обычный расспрос. После него можно сопоставить версии до и после.
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { T } from '@/i18n';
import type { VisitView } from '@/state/caseView';
import { type Hint, type Lead, openQuestions, shiftOf } from '@/state/leads';
import { Button, H, P, Sheet } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space, touch } from '@/ui/theme';

const t = T.spikes.patient;
const labels = t.possibilities;

export function Possibilities({ v, ask, board }: {
  v: VisitView; ask: (id: string) => void; board: () => void;
}) {
  const styles = useStyles();
  const [before, setBefore] = useState<Hint[]>();
  const [picked, setPicked] = useState<Lead>();
  const sent = useRef(false);
  const open = () => {
    sent.current = false;
    setPicked(undefined);
    setBefore(v.hints);
  };
  const close = () => setBefore(undefined);
  const send = (q: Lead) => {
    if (sent.current || v.done.includes(q.exam) || v.unavailable[q.exam]) return;
    sent.current = true;
    setPicked(q);
    ask(q.exam);
  };
  const leads = before && !picked ? openQuestions(v) : [];
  const result = picked && v.groups.find(g => g.exam === picked.exam);
  const line = result && result.lines.find(l => l.f === picked?.finding);
  const first = v.hints[0];
  const tied = v.hints.filter(h => first.word !== undefined ? h.word === first.word : h.outOf10 === first.outOf10).length;
  const title = v.hints.length > 1 ? labels.open : labels.one;
  return (
    <>
      <Pressable testID="likely-open" accessibilityRole="button" accessibilityHint={labels.heading} onPress={open}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}>
        <View style={styles.fill}>
          <Text style={styles.caption}>{`${t.likelyShort} · ${first.word ?? t.outOf10(first.outOf10)}`}</Text>
          <Text numberOfLines={2} style={styles.name}>{tied > 1 ? labels.tied(tied) : first.name}</Text>
        </View>
        <Text style={styles.action}>{`${title} ›`}</Text>
      </Pressable>
      {before && (
        <Sheet visible testID="likely-sheet" onClose={close} closeTitle={picked ? labels.details : labels.back}>
          <H>{picked ? labels.changes : labels.heading}</H>
          {picked && (
            <View style={styles.fact}>
              <Text style={styles.caption}>{T.spikes.talk.questions[picked.exam]}</Text>
              {result && <P testID="likely-answer">{line?.text ?? labels.outside}</P>}
            </View>
          )}
          <View style={styles.box}>
            {!picked && <Text style={styles.caption}>{labels.before}</Text>}
            {before.map(h => (
              <View key={h.id} style={styles.item}>
                <Text style={styles.name}>{h.name}</Text>
                <Text testID={`comparison-${h.id}`} style={styles.value}>
                  {picked && result ? changeLabel(h, v.hints) : h.word ?? t.outOf10(h.outOf10)}
                </Text>
              </View>
            ))}
          </View>
          {picked ? (
            <P muted>{labels.note}</P>
          ) : (
            <>
              <P muted>{leads.length ? labels.explain : labels.none}</P>
              {leads.map(q => (
                <Button key={q.exam} testID={`likely-ask-${q.exam}`} title={T.spikes.talk.questions[q.exam]}
                  hint={labels.price(q.minutes)} kind="plain" onPress={() => send(q)} />
              ))}
              <Button testID="likely-board" kind="plain" title={labels.row} onPress={() => { close(); board(); }} />
            </>
          )}
        </Sheet>
      )}
    </>
  );
}

function changeLabel(h: Hint, after: Hint[]) {
  const d = shiftOf(h, after);
  if (!d) return labels.left;
  if (d[0] === d[1]) return `${h.word ?? t.outOf10(h.outOf10)} · ${labels.unaltered}`;
  return typeof d[0] === 'number' && typeof d[1] === 'number' ? labels.delta(d[0], d[1]) : `${d[0]} → ${d[1]}`;
}

const useStyles = makeStyles(t => ({
  trigger: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: touch, paddingVertical: space.xs },
  fill: { flex: 1 },
  pressed: { opacity: 0.68 },
  action: { color: t.colors.accent, fontWeight: '700', fontSize: 14 },
  caption: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: t.colors.accent },
  name: { fontSize: 14, lineHeight: 19, color: t.colors.ink },
  value: { fontSize: 15, lineHeight: 20, color: t.colors.accent, fontWeight: '700' },
  box: { gap: space.m, padding: space.m, backgroundColor: t.colors.accentSoft, borderRadius: t.shape.radius },
  item: { gap: 2 },
  fact: { gap: space.s, padding: space.m, backgroundColor: t.colors.fresh, borderLeftWidth: 3, borderColor: t.colors.freshLine },
}));
