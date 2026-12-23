import { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { T } from '@/i18n';
import { Portrait } from '@/render/Portrait';
import { interview, type InterviewReview, otherPath, type Path } from '@/state/interview';
import { Button, Card, H, P, Screen, Sheet } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';

const t = T.briefing;
const paths = [0, 1] as const;

interface Attempt {
  topic?: Path;
  guess?: Path;
  last?: { question: string; review: InterviewReview };
}

export function Interview({ number, next }: { number: number; next: (right: boolean | undefined) => void }) {
  const styles = useStyles();
  const [attempt, setAttempt] = useState<Attempt>({});
  const [details, setDetails] = useState(false);
  const { topic, guess, last } = attempt;
  const v = useMemo(() => interview(number, topic, guess), [number, topic, guess]);
  const { reply, review } = v;
  // На следующем шаге у тех же координат другая роль. Второй тап не отвечает за игрока.
  const lastPress = useRef(0);
  const once = (act: () => void) => {
    const now = Date.now();
    if (now - lastPress.current < 320) return;
    lastPress.current = now;
    act();
  };
  const choose = (i: Path) => once(() => setAttempt(topic === undefined ? { topic: i } : { ...attempt, guess: i }));
  const compare = () => {
    if (topic === undefined || !review || !reply) return;
    const alternative = otherPath(topic);
    once(() => setAttempt({ topic: alternative, last: { question: reply.question, review } }));
  };
  const finish = () => once(() => next((last?.review ?? review)?.correct));
  const actions = (
    <View style={styles.actions}>
      {review && topic !== undefined ? (
        <>
          {!last && <Button testID="interview-other" title={t.alternative} hint={v.topics[otherPath(topic)].question} kind="plain" onPress={compare} />}
          <Button testID="interview-next" title={t.next} onPress={finish} />
        </>
      ) : paths.map(i => (
        <Button key={i} testID={reply ? `interview-guess-${i}` : `interview-topic-${i}`} kind="plain" onPress={() => choose(i)}
          title={reply ? v.pair[i].name : v.topics[i].question} hint={reply ? t.hint(v.pair[i].outOf10) : t.minutes(v.topics[i].minutes)} />
      ))}
    </View>
  );
  return (
    <Screen resetKey={`${number}:${topic}:${guess}`} footer={actions}>
      {!reply ? (
        <>
          <View style={styles.gap}>
            <H>{t.start}</H>
            <P muted>{t.rules}</P>
          </View>
          <Card testID="interview-patient">
            <View style={styles.row}>
              <Portrait {...v.portrait} seed={v.portrait.key} size={56} />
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
            <H>{review.correct === undefined ? t.unclear : review.correct ? t.right : t.wrong}</H>
            <P muted>{reply.question}</P>
          </View>
          <Changes review={review} />
          {(review.evidence || review.against) && (
            <Card>
              {review.evidence && <>
                <Text style={styles.caption}>{t.pro(review.evidence.name)}</Text>
                <P>{review.evidence.text}</P>
              </>}
              {review.against && <>
                <Text style={styles.caption}>{t.con(review.against.name)}</Text>
                <P>{review.against.text}</P>
              </>}
            </Card>
          )}
          {last && <>
            <Text style={styles.caption}>{t.previous}</Text>
            <P>{last.question}</P>
            <Changes review={last.review} />
          </>}
          <P muted>{t.caution}</P>
        </>
      ) : (
        <>
          <View style={styles.gap}>
            <H>{t.prompt}</H>
            <P muted>{t.choose}</P>
          </View>
          <View style={styles.answer} testID="interview-reply">
            <View style={styles.row}>
              <Text style={styles.name}>{reply.question}</Text>
              <Text style={styles.value}>{t.minutes(reply.minutesSpent)}</Text>
            </View>
            {reply.brief.map((s, i) => <P key={i}>{s}</P>)}
          </View>
          {reply.brief.length < reply.all.length && (
            <Button testID="interview-more" kind="plain" title={t.more(reply.all.length)} onPress={() => setDetails(true)} />
          )}
          {details && (
            <Sheet testID="interview-full" visible onClose={() => setDetails(false)} closeTitle={t.less}>
              <H>{reply.question}</H>
              {reply.all.map((s, i) => <P key={i}>{s}</P>)}
            </Sheet>
          )}
        </>
      )}
    </Screen>
  );
}

function Changes({ review }: { review: InterviewReview }) {
  const styles = useStyles();
  return (
    <Card>
      {review.values.map(({ name, before, after }, i) => (
        <View key={name} style={styles.gap}>
          <View style={styles.row}>
            <Text style={styles.name}>{name}</Text>
            <Text style={styles.value}>{t.score(before, after)}</Text>
          </View>
          <View style={styles.bar}>
            {Array.from({ length: 10 }, (_, j) => (
              <View key={j} style={[styles.point, j < after && styles.on, j >= before && j < after && styles.gained]} />
            ))}
          </View>
          {i === review.guess || after > before ? (
            <Text style={styles.caption}>{[i === review.guess && t.yourChoice, after > before && t.correct].filter(Boolean).join(' · ')}</Text>
          ) : null}
        </View>
      ))}
    </Card>
  );
}

const useStyles = makeStyles(t => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  gap: { gap: space.xs },
  actions: { gap: space.s },
  fill: { flex: 1 },
  name: { flex: 1, fontSize: 17, lineHeight: 22, color: t.colors.ink, fontWeight: '700' },
  caption: { fontSize: 14, lineHeight: 19, fontWeight: '700', color: t.colors.accent },
  value: { fontFamily: t.fonts.mono, color: t.colors.ink, fontSize: 15 },
  answer: { gap: space.m, padding: space.l, borderRadius: 12, backgroundColor: t.colors.fresh, borderLeftWidth: 4, borderColor: t.colors.freshLine },
  bar: { flexDirection: 'row', gap: space.xs },
  point: { flex: 1, height: 8, borderRadius: 2, backgroundColor: t.colors.line },
  on: { backgroundColor: t.colors.accent },
  gained: { backgroundColor: t.colors.green },
}));
