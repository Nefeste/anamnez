// Полоса не выбирает диагноз и не двигает часы. Только явное нажатие на вопрос
// делает обычный расспрос. После него можно сопоставить версии до и после.
import { useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { play } from '@/audio/sounds';
import { T } from '@/i18n';
import { db } from '@/content';
import type { VisitView } from '@/state/caseView';
import { type Hint, type Lead, highlighted, openQuestions, replyEvidence, shiftOf } from '@/state/leads';
import { Button, H, P, Sheet } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space, touch } from '@/ui/theme';
import { AnswerNotes } from './AnswerNotes';
import { comparisonReply, joinSaid } from './reply';

const t = T.spikes.patient;
const labels = t.possibilities;
const shownValue = (h: Hint) => h.word ?? (h.estimate ? T.daily.percent(h.estimate) : t.outOf10(h.outOf10));

export function Possibilities({ v, ask, board, remember }: {
  remember: (exam: string, ids: string[], focus?: string) => void;
  v: VisitView; ask: (id: string) => void; board: () => void;
}) {
  const styles = useStyles();
  const [before, setBefore] = useState<Hint[]>();
  const [picked, setPicked] = useState<Lead>();
  const sent = useRef(false);
  const open = () => {
    play('page');
    sent.current = false;
    setPicked(undefined);
    setBefore(v.hints);
  };
  const send = (q: Lead) => {
    if (sent.current || v.done.includes(q.exam) || v.unavailable[q.exam]) return;
    sent.current = true;
    setPicked(q);
    ask(q.exam);
  };
  const leads = before && !picked ? openQuestions(v) : [];
  const result = picked && v.groups.find(g => g.exam === picked.exam);
  const rows = result && before ? replyEvidence(v, before, result) : [];
  const highlights = highlighted(rows).map(l => l.f);
  const { said, extra } = comparisonReply(result?.lines ?? [], picked?.finding);
  const close = () => {
    if (result) remember(result.exam, highlights, picked?.finding);
    setBefore(undefined);
  };
  // Сначала виден сдвиг и ближайшее возражение. Остальные версии остаются на листе.
  const rank = (r: typeof rows[number]) => r.added ? 2 : r.up ? 0 : r.down ? 1 : 3;
  const sorted = [...rows].sort((a, b) => rank(a) - rank(b));
  const indirect = sorted.find(r => r.up && !r.pro && !r.added);
  const first = v.hints[0];
  const tied = v.hints.filter(h => shownValue(h) === shownValue(first)).length;
  const title = v.hints.length > 1 ? labels.open : labels.one;
  return (
    <>
      <Pressable testID="likely-open" accessibilityRole="button" accessibilityHint={labels.heading} onPress={open}
        style={({ pressed }) => [styles.trigger, pressed && styles.pressed]}>
        <View style={styles.fill}>
          <Text style={styles.caption}>{`${t.likelyShort} · ${shownValue(first)}`}</Text>
          <Text numberOfLines={2} style={styles.name}>{tied > 1 ? labels.tied(tied) : first.name}</Text>
        </View>
        <Text style={styles.action}>{`${title} ›`}</Text>
      </Pressable>
      {before && (
        <Sheet visible testID="likely-sheet" resetKey={picked?.exam} onClose={close} closeTitle={picked ? labels.details : labels.back}>
          <H>{picked ? labels.changes : labels.heading}</H>
          {!picked && (
            <>
              <P muted>{leads.length ? labels.explain : labels.none}</P>
              {leads.map(q => (
                <Button key={q.exam} testID={`likely-ask-${q.exam}`} title={T.spikes.talk.questions[q.exam]}
                  hint={T.choices.focus(db.findings[q.finding].name.ru, q.minutes)} kind="plain" onPress={() => send(q)} />
              ))}
            </>
          )}
          {picked && (
            <View testID="likely-reply" style={[styles.fact, !!extra && !!result?.unclear && styles.withNote]}>
              <Text style={styles.caption}>{T.spikes.talk.questions[picked.exam]}</Text>
              {result && <P testID="likely-answer">{joinSaid(said.map(l => l.text)).join(' ') || labels.outside}</P>}
              {extra && <Text style={styles.why} testID="likely-focus">{T.choices.forComparison(extra.text)}</Text>}
              {result?.unclear && <AnswerNotes key={result.key} group={result} prefix="likely" compact />}
            </View>
          )}
          <View style={styles.box}>
            {!picked && <Text style={styles.caption}>{labels.before}</Text>}
            {sorted.length ? sorted.map(r => (
              <View key={r.h.id} style={styles.item}>
                <Text style={styles.name}>{r.h.name}</Text>
                <Text testID={`comparison-${r.h.id}`} style={styles.value}>
                  {before.some(b => b.id === r.h.id)
                    ? changeLabel(r.h, v.hints) : labels.newEntry(shownValue(r.h))}
                </Text>
                {r === indirect && <Text style={styles.why}>{labels.relative}</Text>}
                {(r.up || r.down) && r.pro && <Text style={styles.why}>{labels.supports(r.pro.text)}</Text>}
                {r.against.length > 0 && (
                  <Text style={styles.why}>{labels.against(joinSaid(r.against.map(l => l.text)).join(' '))}</Text>
                )}
              </View>
            )) : before.map(h => (
              <View key={h.id} style={styles.item}>
                <Text style={styles.name}>{h.name}</Text>
                <Text testID={`comparison-${h.id}`} style={styles.value}>
                  {picked && result ? changeLabel(h, v.hints) : shownValue(h)}
                </Text>
              </View>
            ))}
          </View>
          {picked ? (
            <P muted>{labels.note}</P>
          ) : (
            <Button testID="likely-board" kind="plain" title={labels.row} onPress={() => { close(); board(); }} />
          )}
        </Sheet>
      )}
    </>
  );
}

function changeLabel(h: Hint, after: Hint[]) {
  const d = shiftOf(h, after);
  if (!d) return labels.left;
  if (d[0] === d[1]) return `${shownValue(h)} · ${labels.unaltered}`;
  if (typeof d[0] === 'number' && typeof d[1] === 'number') {
    return h.estimate ? T.daily.shift(d[0], d[1]) : labels.delta(d[0], d[1]);
  }
  return `${d[0]} → ${d[1]}`;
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
  item: { gap: space.xs },
  why: { fontSize: 14, lineHeight: 20, color: t.colors.ink },
  // У ответа с отдельным доводом и пояснением сохраняем всю кнопку
  // «Сверить реплики» над нижней панелью при крупном тексте.
  withNote: { gap: space.xs, paddingHorizontal: space.s, paddingVertical: space.xs },
  fact: { gap: space.s, padding: space.m, backgroundColor: t.colors.fresh, borderLeftWidth: 3, borderColor: t.colors.freshLine },
}));
