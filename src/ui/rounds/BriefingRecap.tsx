import { useMemo } from 'react';
import { View } from 'react-native';
import { T } from '@/i18n';
import { type Activity, type Briefing, recentScore, sequence } from '@/state/briefing';
import { filmTask } from '@/state/film';
import { coursePatient, interview } from '@/state/interview';
import { H, P } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';
import { labResult } from './Lab';
import { RoundButton } from './RoundButton';

const t = T.briefing;

// В слоте достаточно номеров. Берём только показанную первую реплику из той же
// колоды. Проверка второго вопроса или повтор ошибки не подменяет её в итогах.
function recap(run: Briefing) {
  const summary: Partial<Record<Activity,string>> = {};
  if (run.programme !== 'course') return summary;
  const { number, opening } = run;
  if (opening) {
    const { reply, review } = interview(coursePatient(number), opening.topic, opening.guess, run.deck);
    if (reply && review && review.correct !== undefined) {
      const line = review.values[review.winner];
      summary.interview = t.recap.reply(reply.answer, line.name, line.after - line.before);
    }
  }
  const film = filmTask(number, run.programme);
  if (film) summary.film = t.recap.image(film.mark.label, film.title);
  if (run.results[sequence(number).indexOf('lab')]) summary.lab = labResult(number, !!run.planShown);
  return summary;
}

export function BriefingRecap({ run, repeat }: { run: Briefing; repeat: (i: number) => void }) {
  const styles = useStyles();
  const { results, corrected } = run;
  const summaries = useMemo(() => recap(run), [run]);
  const score = recentScore(run);
  // На коротком экране первыми показываем промах и путь к повтору.
  // Номер в сохранении остаётся исходным, даже если строка поднялась.
  const rows = sequence(run.number).map((activity, i) => ({
    activity, i, rank: results[i] ? 2 : corrected.includes(i) ? 1 : 0,
  })).sort((a,b) => a.rank - b.rank);
  const anyError = results.some(value => !value);
  return (
    <View testID="briefing-result" style={styles.results}>
      <H>{t.solved(results.filter(Boolean).length)}</H>
      {score && <Text testID="briefing-recent" style={styles.recent}>{t.recap.recent(score.count, score.earned, score.max)}</Text>}
      {rows[0]?.rank === 0 && <P muted>{t.fixOne}</P>}
      {rows.map(({activity, i}) => {
        const detail = summaries[activity];
        return (
          <View key={activity} testID={`summary-${activity}`} style={styles.card}>
            <View style={styles.row}>
              <Text style={[styles.stamp, results[i] && styles.won]}>{results[i] ? '✓' : i + 1}</Text>
              <View style={styles.body}>
                <Text style={styles.title}>{t.stages[activity]}</Text>
                {!!detail && <Text testID={`recap-${activity}`} style={styles.detail}>{detail}</Text>}
                {(!results[i] || !detail) && <P muted>{results[i] === null ? t.skipped : results[i] ? t.won : t.missed}</P>}
              </View>
            </View>
            {corrected.includes(i)
              ? <Text style={styles.corrected}>{activity === 'interview' ? t.secondPlan : t.corrected}</Text>
              : !results[i] && (
                <RoundButton testID={`practice-${activity}`} title={t.repeat[activity]} kind="plain"
                  hint={t.tips[activity]} onPress={() => repeat(i)} />
              )}
          </View>
        );
      })}
      {anyError && rows[0]?.rank !== 0 && <P muted>{t.retryInfo}</P>}
    </View>
  );
}

const useStyles = makeStyles(t => ({
  results: { gap: space.s },
  recent: { fontSize: 15, fontWeight: '700', color: t.colors.accent },
  card: { gap: space.s, borderRadius: t.shape.radius, backgroundColor: t.colors.card, borderWidth: 1,
    borderColor: t.colors.edge, paddingHorizontal: space.m, paddingVertical: space.s },
  body: { flex: 1, gap: 2 },
  title: { color: t.colors.ink, fontSize: 16, fontWeight: '700' },
  detail: { color: t.colors.ink, fontSize: 14, lineHeight: 19 },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  stamp: { fontSize: 17, fontWeight: '700', textAlign: 'center', width: 33, lineHeight: 31,
    borderWidth: 1, borderRadius: t.shape.radius, color: t.colors.accent, borderColor: t.colors.accent },
  won: { color: t.colors.green, borderColor: t.colors.green },
  corrected: { fontWeight: '700', color: t.colors.green, fontSize: 15 },
}));
