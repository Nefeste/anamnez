// Ответы сверяются только после закрытия. Доводы — те же, что видны на доске гипотез.
import { View } from 'react-native';
import type { Evidence, VisitView } from '@/state/caseView';
import { T } from '@/i18n';
import { H, P } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';
import { answerDifferences, changesFor, remainingChecks } from './changes';

const t = T.review;

export function AnswerCheck({ view, summary = false }: { view: VisitView; summary?: boolean }) {
  const styles = useStyles();
  const entries = answerDifferences(view);
  if (!entries.length) return summary ? null : <P>{t.noMistakes}</P>;
  return (
    <View testID={summary ? 'visit-replies' : 'review-replies'} style={styles.stack}>
      <Text style={styles.heading}>{t.response}</Text>
      <P muted>{summary ? t.noteShort : t.note}</P>
      {entries.slice(0, summary ? 3 : undefined).map(r => (
        <View key={r.key + r.f} style={styles.slot}>
          {!summary && <P muted>{`${r.at} · ${r.name}`}</P>}
          <P>{r.text}</P>
          <Text style={styles.accent}>{r.shown ? t.positive : t.negative}</Text>
        </View>
      ))}
    </View>
  );
}

function Facts({ title, rows, id }: { title: string; rows: Evidence[]; id: string }) {
  const styles = useStyles();
  return (
    <View testID={id} style={styles.slot}>
      <Text style={styles.heading}>{title}</Text>
      {rows.length === 0 && <P muted>{t.none}</P>}
      {rows.map(r => <P key={r.f}>{r.text}</P>)}
    </View>
  );
}

export function VisitEvidence({ view }: { view: VisitView }) {
  const styles = useStyles();
  const h = view.reviewHypothesis;
  const x = view.decision;
  if (!h || !x) return null;
  const measurements = changesFor(view);
  const available = remainingChecks(view);
  const confidence = t.share(undefined, Math.floor(x.confidence * 100), false, x.confidence > 0 && x.confidence < 0.01);
  return (
    <>
      <Text style={styles.heading}>{h.name}</Text>
      <Text style={styles.accent} testID="review-score">{t.score(confidence)}</Text>
      {measurements.length > 0 && (
        <View testID="review-measures" style={styles.stack}>
          <Text style={styles.heading}>{t.earned}</Text>
          {measurements.map(q => (
            <View key={q.i} style={[styles.slot, styles.marked]}>
              <Text style={styles.heading}>{q.label}</Text>
              <P>{q.result}</P>
              <Text style={styles.rate}>{t.share(q.before, q.after, q.beforeSmall, q.chosenSmall)}</Text>
            </View>
          ))}
          <P muted>{t.counted}</P>
        </View>
      )}
      <Facts title={t.pro} rows={h.pro} id="review-for" />
      <Facts title={t.con} rows={h.con} id="review-against" />
      <View testID="review-done" style={styles.slot}>
        <Text style={styles.heading}>{t.checks}</Text>
        {h.clinical && <P>{T.spikes.differential.clinical}</P>}
        {h.confirm.map(item => (
          <P key={item.exam}>{`${item.name} · ${item.done ? item.state === 'unknown' ? t.pending : t.ready : t.notYet}`}</P>
        ))}
      </View>
      <View testID="review-next" style={styles.stack}>
        <H>{t.next}</H>
        {available.length ? (
          <>
            {h.confirm.filter(c => available.includes(c.exam)).map(c => <P key={c.exam}>{c.name}</P>)}
            {h.unchecked.filter(c => c.exam && available.includes(c.exam) && !h.confirm.some(o => o.exam === c.exam))
              .map(r => <P key={r.f}>{r.text}</P>)}
            <P muted>{t.careful}</P>
          </>
        ) : <P>{t.complete}</P>}
      </View>
    </>
  );
}

const useStyles = makeStyles(t => ({
  heading: { color: t.colors.ink, fontSize: 16, fontWeight: '700' },
  stack: { gap: space.s },
  slot: { padding: space.m, gap: space.s, borderRadius: t.shape.radius, backgroundColor: t.colors.bg },
  marked: { borderLeftWidth: 4, borderLeftColor: t.colors.accent, backgroundColor: t.colors.accentSoft },
  rate: { fontFamily: t.fonts.mono, color: t.colors.ink, fontSize: 16 },
  accent: { fontSize: 15, fontWeight: '700', color: t.colors.accent },
}));
