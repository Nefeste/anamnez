import { type ReactNode } from 'react';
import { View } from 'react-native';
import { T } from '@/i18n';
import { interviewCheck, type CheckChoice, type InterviewReview, type Path } from '@/state/interview';
import { Card } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space, touch, useTheme } from '@/ui/theme';
import { ScoreCursor } from './Resolution';
import { RoundKey } from './RoundButton';

const t = T.briefing;
const c = t.check;
const paths = [0, 1] as const;

/** На полосе видны и прежняя граница, и результат. Контуром оставлены потерянные очки. */
function Movement({ review, index, compact }: { review: InterviewReview; index: Path; compact?: boolean }) {
  const styles = useStyles();
  const { name, before, after } = review.values[index];
  const note = [index === review.guess && t.yourChoice, after > before && t.correct].filter(Boolean).join(' · ');
  const score = <Text style={styles.score}>{t.score(before, after)}</Text>;
  const bar = (
    <View testID={compact !== undefined ? `interview-track-${index}` : undefined} style={styles.track} aria-hidden>
      {Array.from({ length: 10 }, (_, j) => (
        <View key={j} style={[styles.point, j < after && styles.on, j >= before && j < after && styles.gained,
          j >= after && j < before && styles.lost]} />
      ))}
      {compact !== undefined && <ScoreCursor from={before} to={after} />}
    </View>
  );
  if (compact) return (
    <>
      <Text style={styles.fullName}>{name}</Text>
      <View style={styles.line}>
        <Text style={[styles.note, styles.fill]}>{note || (before === after ? c.steady : c.lost)}</Text>
        {score}
      </View>
      {bar}
    </>
  );
  return (
    <>
      <View style={styles.line}><Text style={styles.name}>{name}</Text>{score}</View>
      {bar}
      {!!note && <Text style={styles.note}>{note}</Text>}
    </>
  );
}

export function Changes({ review }: { review: InterviewReview }) {
  const styles = useStyles();
  return (
    <Card>
      {paths.map(i => (
        <View key={i} style={styles.data}><Movement review={review} index={i} /></View>
      ))}
    </Card>
  );
}

type Answer = NonNullable<NonNullable<ReturnType<typeof interviewCheck>>['answer']>;

function explanation(answer: Answer, review: InterviewReview, compare: boolean) {
  const { left, right } = answer;
  if (compare) return c.result(left, right);
  if (left === right) return c.equal(left);
  const gain = review.values[review.winner].after;
  const rival = review.values[review.winner === 0 ? 1 : 0].after;
  return gain > rival ? c.ahead(gain, rival) : c.behind(gain, rival);
}

function Option({ value, label, answer, onPick, solution, children }: {
  value: CheckChoice; label: string; solution: string; answer?: Answer; onPick: (v: CheckChoice) => void; children: ReactNode;
}) {
  const styles = useStyles();
  const theme = useTheme();
  const testID = `interview-check-${value}`;
  if (!answer) return (
    <RoundKey testID={testID} radius={theme.shape.radius} face={[styles.option, value === 'tie' && styles.center]}
      accessibilityRole="button" accessibilityLabel={label} onPress={() => onPick(value)}>
      {children}
    </RoundKey>
  );
  const correct = answer.winner === value;
  return (
    <View testID={testID} style={[styles.option, styles.done]}>
      {children}
      {correct && <Text style={styles.tag}>{solution}</Text>}
    </View>
  );
}

/** Первая ветвь учит отличать рост от лидерства. На второй сравниваются
 * результаты двух независимых вопросов, без доступа к следующей карточке. */
export function InterviewCheck({ review, question, last, choice, predicted, onPick, compact }: {
  compact: boolean; review: InterviewReview; question: string; last?: { question: string; review: InterviewReview };
  choice?: CheckChoice; predicted: boolean; onPick: (value: CheckChoice) => void;
}) {
  const styles = useStyles();
  const check = interviewCheck(review, last?.review, choice);
  if (!check) return <Changes review={review} />;
  const { answer } = check;
  const compare = check.kind === 'gap';
  const options = last ? [last, { question, review }] : undefined;
  const same = compare ? c.both : c.tie;
  const labels = !compare ? t.leaders : predicted ? t.predictions : [c.both, c.previous, c.current];
  const caption = (pick: CheckChoice) => labels[pick === 'tie' ? 0 : pick + 1];
  return (
    <>
      <View style={styles.group} testID="interview-check">
        {answer ? (
          <View style={styles.separate} testID="interview-check-result" accessibilityLiveRegion="polite">
            <Text style={styles.note}>{compare ? c.optionalGap : c.optionalLeader}</Text>
            <Text testID="interview-forecast-result" style={styles.explanation}>{c.pair(caption(answer.choice), caption(answer.winner))}</Text>
            <Text style={styles.explanation}>
              <Text style={answer.correct ? styles.tag : styles.wrong}>{answer.correct ? c.ok : c.look}</Text>
              {' · '}{explanation(answer, review, compare)}
            </Text>
          </View>
        ) : (
          <View style={styles.line}>
            <View style={styles.prompt}>
              <Text style={styles.hint}>{c.optional}</Text>
              <Text style={styles.heading}>{compare ? c.gap : c.leader}</Text>
            </View>
            <Option value="tie" label={same} solution={same} onPick={onPick}>
              <Text style={styles.equal}>{same}</Text>
            </Option>
          </View>
        )}
        {paths.map(i => {
          const path = options?.[i];
          const line = review.values[i];
          const [a, b] = (path?.review ?? review).values;
          const label = path ? [path.question, c.after(a.after, b.after)]
            : [line.name, c.movement(line.before, line.after), i === review.guess && t.yourChoice, i === review.winner && t.correct];
          return (
            <Option key={i} label={label.filter(Boolean).join('. ')} solution={compare ? c.wider : c.leaders}
              value={i} answer={answer} onPick={onPick}>
              {path ? (
                <>
                  <Text style={styles.note}>{i === 0 ? c.previous : c.current}</Text>
                  <View style={styles.line}>
                    <Text style={styles.name}>{path.question}</Text>
                    <Text style={styles.score}>{c.scores(a.after, b.after)}</Text>
                  </View>
                </>
              ) : <Movement review={review} index={i} compact={compact} />}
            </Option>
          );
        })}
      </View>
      {compare && <Changes review={review} />}
    </>
  );
}

const useStyles = makeStyles(t => ({
  group: { gap: space.s },
  data: { gap: space.xs },
  prompt: { flex: 1, gap: space.xs },
  line: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  heading: { color: t.colors.ink, fontWeight: '700', fontSize: 19, lineHeight: 24 },
  explanation: { color: t.colors.ink, fontSize: 16, lineHeight: 21 },
  hint: { color: t.colors.muted, fontSize: 15, lineHeight: 19 },
  option: { paddingVertical: 6, paddingHorizontal: space.m, gap: space.xs, minHeight: touch, justifyContent: 'center' },
  center: { alignItems: 'center' },
  name: { color: t.colors.ink, fontSize: 16, lineHeight: 20, flex: 1, fontWeight: '700' },
  fill: { flex: 1 },
  fullName: { color: t.colors.ink, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  equal: { color: t.colors.accent, fontSize: 16, lineHeight: 20, fontWeight: '700' },
  score: { fontFamily: t.fonts.mono, fontSize: 16, color: t.colors.ink },
  note: { color: t.colors.accent, fontSize: 14, lineHeight: 18 },
  track: { flexDirection: 'row', gap: space.xs },
  point: { flex: 1, height: 8, borderRadius: 2, backgroundColor: t.colors.chartTrack },
  on: { backgroundColor: t.colors.chart },
  gained: { backgroundColor: t.colors.green },
  lost: { backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.muted },
  done: { backgroundColor: t.colors.card, borderRadius: t.shape.radius, borderWidth: 1, borderColor: t.colors.edge },
  separate: { padding: space.m, borderRadius: t.shape.radius, backgroundColor: t.colors.accentSoft, gap: space.xs },
  tag: { color: t.colors.green, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  wrong: { color: t.colors.danger, fontSize: 15, lineHeight: 20, fontWeight: '700' },
}));
