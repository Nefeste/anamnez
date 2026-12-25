// Ответы сверяются только после закрытия. Доводы — те же, что видны на доске гипотез.
import { useState } from 'react';
import { View } from 'react-native';
import { examInfo, examsByAction, type Evidence, type VisitView } from '@/state/caseView';
import { T } from '@/i18n';
import { H, P, Tabs } from '@/ui/components';
import { Text } from '@/ui/text';
import { useCardTabNames } from './CardTabs';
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

function NextActions({ view, ids }: { view: VisitView; ids: string[] }) {
  const styles = useStyles();
  const { labels } = useCardTabNames();
  const tabs = examsByAction(view.portrait);
  return (
    <>
      {ids.map((id, i) => {
        const item = examInfo(id);
        const tab = tabs.ask.includes(id) ? 'ask' : tabs.examine.includes(id) ? 'examine' : 'order';
        return (
          <View key={id} style={[styles.slot, !i && styles.marked]}>
            <Text style={styles.heading}>{item.name}</Text>
            <Text style={styles.accent}>{t.lookHere(labels[tab])}</Text>
            <P muted>{t.quickCheck(view.bedside?.[id] ?? view.minutes?.[id] ?? item.minutes, T.common.rub(item.cost))}</P>
          </View>
        );
      })}
    </>
  );
}

export function VisitEvidence({ view }: { view: VisitView }) {
  const styles = useStyles();
  const [source, select] = useState<'correct' | 'own'>('correct');
  const other = !!view.correctHypothesis;
  const correct = other && source === 'correct';
  const h = correct ? view.correctHypothesis : view.reviewHypothesis;
  const x = view.decision;
  if (!h || !x) return null;
  const measurements = changesFor(view, undefined, correct);
  const available = remainingChecks(view, correct);
  const last = x.timeline[x.timeline.length - 1];
  const value = correct ? last?.truthPct : Math.floor(x.confidence * 100);
  const small = correct ? last?.truthSmall : x.confidence > 0 && x.confidence < 0.01;
  const next = (
    <View testID="review-next" style={styles.stack}>
      <H>{other ? correct ? t.nextForRight : t.nextForOwn : t.next}</H>
      {available.length ? (
        <>
          {other ? <NextActions view={view} ids={available} /> : (
            <>
              {h.confirm.filter(c => available.includes(c.exam)).map(c => <P key={c.exam}>{c.name}</P>)}
              {h.unchecked.filter(c => c.exam && available.includes(c.exam) && !h.confirm.some(o => o.exam === c.exam))
                .map(r => <P key={r.f}>{r.text}</P>)}
            </>
          )}
          <P muted>{t.careful}</P>
        </>
      ) : <P>{t.complete}</P>}
    </View>
  );
  return (
    <>
      {other && (
        <Tabs<'correct' | 'own'> items={[{ key: 'correct', title: t.right }, { key: 'own', title: t.own }]}
          value={source} onChange={select} testPrefix="proof" />
      )}
      {other && <Text style={styles.accent}>{correct ? t.expected : t.selectedVersion}</Text>}
      <Text testID="review-version" style={styles.heading}>{h.name}</Text>
      {value !== undefined && <Text style={styles.accent} testID="review-score">{t.score(t.share(undefined, value, false, small))}</Text>}
      {other && next}
      {measurements.length > 0 && (
        <View testID="review-measures" style={styles.stack}>
          <Text style={styles.heading}>{t.earned}</Text>
          {measurements.map(q => (
            <View key={q.i} style={[styles.slot, styles.marked]}>
              <Text style={styles.heading}>{q.label}</Text>
              <P>{q.result}</P>
              <Text style={styles.rate}>{t.share(q.before, q.after, q.beforeSmall, q.afterSmall)}</Text>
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
      {!other && next}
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
