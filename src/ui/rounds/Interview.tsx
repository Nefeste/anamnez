import { useMemo } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { play } from '@/audio/sounds';
import { T } from '@/i18n';
import { Portrait } from '@/render/Portrait';
import { useSettings } from '@/state/settings';
import type { Attempt } from '@/state/briefing';
import { coursePatient, explainGap, forecastChoices, interview, type InterviewDeck, type InterviewReview, otherPath, type Path } from '@/state/interview';
import { Card, H, P, Screen } from '@/ui/components';
import { useAnswerSound } from './Resolution';
import { RoundButton, RoundKey } from './RoundButton';
import { InterviewCheck, Changes } from './InterviewCheck';
import { Text } from '@/ui/text';
import { makeStyles, space, touch } from '@/ui/theme';

const t = T.briefing;
const paths = [0, 1] as const;

export function Interview({ number, deck, course, next, nextLabel, attempt, setAttempt, practice }: {
  deck: InterviewDeck; course: boolean;
  practice: boolean;
  number: number; next: (right: boolean | undefined, mastered?: boolean) => void; nextLabel: string;
  attempt: Attempt; setAttempt: (v: Attempt) => void;
}) {
  const styles = useStyles();
  const { height, fontScale } = useWindowDimensions();
  // На низком экране сначала показываем все три варианта. Повтор реплики
  // остаётся рядом с её разбором, не отнимая место у второго ответа.
  const compact = height < 580 * useSettings().textScale * fontScale;
  const { topic, guess, previous } = attempt;
  const patient = course ? coursePatient(number) : number;
  const last = useMemo(() => {
    if (topic === undefined || previous === undefined) return;
    const old = interview(patient, otherPath(topic), previous, deck);
    if (old.review && old.reply) return { ...old.reply, review: old.review };
  }, [patient, topic, previous, deck]);
  const v = useMemo(() => interview(patient, topic, guess, deck), [patient, topic, guess, deck]);
  const { reply, review } = v;
  const contrast = last && review && explainGap(last.review, review);
  const announce = useAnswerSound(review);
  const canPredict = course && number > 0;
  const leader = canPredict && !last;
  const gap = last ? Math.abs(last.review.values[0].after - last.review.values[1].after) : undefined;
  const choices = forecastChoices(gap);
  const forecast = attempt.forecast !== undefined && choices.includes(attempt.forecast) ? attempt.forecast : undefined;
  const choose = (i: Path) => {
    if (topic === undefined) play('page');
    else announce();
    setAttempt(topic === undefined ? { topic: i } : { topic, previous, guess: i, check: forecast, ...(forecast !== undefined ? { predicted: true } : {}) });
  };
  const compare = () => {
    if (topic === undefined || !review || !reply) return;
    const alternative = otherPath(topic);
    play('page');
    setAttempt({ topic: alternative, previous: guess });
  };
  const finish = () => next((last?.review ?? review)?.correct, !!last && review?.correct);
  const actions = (
    <View style={styles.actions}>
      {review && topic !== undefined ? (
        <>
          {!last && !(practice && review.correct) && (
            <RoundButton testID="interview-other" title={t.alternative} hint={v.topics[otherPath(topic)].question} kind="plain" onPress={compare} />
          )}
          <RoundButton testID="interview-next" title={nextLabel} onPress={finish} />
        </>
      ) : paths.map(i => (
        <RoundButton key={i} testID={reply ? `interview-guess-${i}` : `interview-topic-${i}`} kind="plain" onPress={() => choose(i)}
          title={reply ? (leader ? t.numbered(i + 1, v.pair[i].name) : v.pair[i].name) : v.topics[i].question} hint={reply ? t.hint(v.pair[i].outOf10) : undefined} />
      ))}
    </View>
  );
  return (
    <Screen resetKey={`${number}:${topic}:${guess}:${attempt.check}`} footer={actions}>
      {!reply ? (
        <>
          <View style={styles.gap}>
            <H>{t.start}</H>
            <P muted>{practice ? t.practiceQuestion : t.rules}</P>
          </View>
          <Card testID="interview-patient">
            <View style={styles.row}>
              <Portrait sex={v.portrait.sex} age={v.portrait.age} seed={v.portrait.key} size={56} />
              <Text style={styles.name}>{v.title}</Text>
            </View>
            <P>{v.complaints.join('. ')}</P>
          </Card>
          <Card>
            <Text style={styles.caption}>{t.before}</Text>
            {v.pair.map(h => (
              <View key={h.id} style={styles.row}>
                <View style={styles.fill}><P>{h.name}</P></View>
                <Text style={styles.value}>{t.points(h.outOf10)}</Text>
              </View>
            ))}
          </Card>
        </>
      ) : review ? (
        <>
          <View testID="interview-result" style={styles.gap}>
            {attempt.check !== undefined && <Text style={styles.caption}>{!practice && !last ? t.scored : t.other}</Text>}
            <H>{review.correct === undefined ? t.unclear : review.correct ? t.right : t.wrong}</H>
            {attempt.check !== undefined && guess !== undefined && review.correct !== undefined &&
              <Text testID="interview-growth" style={styles.topic}>{t.growth(guess, review.winner, gain(review))}</Text>}
            {!compact && <P>{reply.answer}</P>}
            {last && review.correct !== undefined && last.review.correct !== undefined && (
              <Text testID="interview-difference" style={styles.topic}>
                {last.review.winner === review.winner ? t.sameWinner(gain(last.review), gain(review)) : t.changedWinner}
              </Text>
            )}
          </View>
          <InterviewCheck compact={compact} review={review} question={reply.question} last={last} choice={attempt.check} predicted={!!attempt.predicted}
            onPick={check => {
              play('tap');
              setAttempt({ ...attempt, check });
            }} />
          {last?.review.estimate && review.estimate && last.review.winner === review.winner && (
            <View testID="interview-share" style={styles.answer}>
              <Text style={styles.topic}>{t.shareOf(review.values[review.winner].name)}</Text>
              <View style={styles.gap}>
                <P>{last.answer}</P>
                <Text style={styles.caption}>{t.share(last.review.estimate.confidence, last.review.values[review.winner].after)}</Text>
              </View>
              <View style={styles.gap}>
                <P>{reply.answer}</P>
                <Text style={styles.caption}>{t.share(review.estimate.confidence, review.values[review.winner].after)}</Text>
              </View>
              <P muted>{t.weight}</P>
            </View>
          )}
          {contrast && (
            <View testID="interview-weight" style={styles.answer}>
              <Text style={styles.topic}>{t.effect[contrast.effect]}</Text>
              <P>{t.compareScores(contrast.name, contrast.before, contrast.larger, contrast.smaller, contrast.fixed)}</P>
            </View>
          )}
          {(compact || review.evidence || review.against) && (
            <Card>
              {compact && <>
                <Text style={styles.caption}>{reply.question}</Text>
                <P>{reply.answer}</P>
              </>}
              {review.evidence && <>
                <Text style={styles.caption}>{t.pro(review.evidence.name)}</Text>
                <P>{review.evidence.text}</P>
              </>}
              {review.against && <>
                <Text style={styles.caption}>{t.con(review.against.name)}</Text>
                <P>{review.against.text}</P>
                {!review.evidence && <P muted>{t.shift(review.values[review.winner].name)}</P>}
              </>}
              {!review.against && review.values.filter(v => v.after < v.before).map(v =>
                <P key={v.name} muted>{t.relative(v.name)}</P>)}
            </Card>
          )}
          {last && <>
            <Text style={styles.caption}>{t.previous}</Text>
            <P>{last.answer}</P>
            <Changes review={last.review} />
          </>}
          <P muted>{t.caution}</P>
        </>
      ) : (
        <>
          <View style={styles.gap}>
            <H>{t.prompt}</H>
            <P muted>{last || practice ? t.training : t.choose}</P>
          </View>
          <View style={styles.answer} testID="interview-reply">
            <Text style={styles.topic}>{reply.question}</Text>
            <H>{reply.answer}</H>
          </View>
          {canPredict && (
            <View style={styles.gap} testID="interview-forecast">
              <Text style={styles.topic}>{gap === undefined ? t.leaderBefore : t.predict(gap)}</Text>
              <View style={styles.forecastRow}>
                {choices.map(v => {
                  const i = v === 'tie' ? 0 : v + 1;
                  const active = forecast === v;
                  return (
                    <RoundKey key={v} testID={`forecast-${v}`} accessibilityRole="button" accessibilityState={{ selected: active }}
                      radius={styles.choice.borderRadius} style={styles.fill}
                      face={[styles.choice, active && styles.chosen]} onPress={() => {
                        play('tap');
                        setAttempt({ ...attempt, forecast: active ? undefined : v });
                      }}>
                      <Text style={[styles.choiceText, active && styles.chosenText]}>{(last ? t.predictions : t.leaders)[i]}</Text>
                    </RoundKey>
                  );
                })}
              </View>
            </View>
          )}
          <Card>
            <View style={styles.row}>
              <Portrait seed={v.portrait.key} sex={v.portrait.sex} age={v.portrait.age} size={44} />
              <Text style={styles.name}>{v.title}</Text>
            </View>
            <P>{v.complaints.join('. ')}</P>
          </Card>
        </>
      )}
    </Screen>
  );
}

function gain(review: InterviewReview) {
  const { before, after } = review.values[review.winner];
  return after - before;
}

const useStyles = makeStyles(t => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  topic: { fontWeight: '700', fontSize: 15, lineHeight: 20, color: t.colors.accent },
  gap: { gap: space.xs },
  actions: { gap: space.s },
  forecastRow: { flexDirection: 'row', gap: space.xs },
  choice: { justifyContent: 'center', alignItems: 'center', minHeight: touch, borderRadius: t.shape.radius, padding: space.xs },
  choiceText: { color: t.colors.accent, fontSize: 15, lineHeight: 19, fontWeight: '700', textAlign: 'center' },
  chosen: { backgroundColor: t.colors.accent },
  chosenText: { color: t.colors.onAccent },
  fill: { flex: 1 },
  name: { flex: 1, fontSize: 17, lineHeight: 22, color: t.colors.ink, fontWeight: '700' },
  caption: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: t.colors.accent },
  value: { fontFamily: t.fonts.mono, color: t.colors.ink, fontSize: 15 },
  answer: { gap: space.m, padding: space.l, borderRadius: 12, backgroundColor: t.colors.fresh, borderLeftWidth: 4, borderColor: t.colors.freshLine },
}));
