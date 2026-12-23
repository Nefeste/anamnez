import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { View } from 'react-native';
import { T } from '@/i18n';
import { Portrait } from '@/render/Portrait';
import type { Attempt } from '@/state/briefing';
import { interview, type InterviewReview, otherPath, type Path } from '@/state/interview';
import { Button, Card, H, P, Screen } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';

const t = T.briefing;
const paths = [0, 1] as const;

export function Interview({ number, next, nextLabel, attempt, setAttempt, practice }: {
  practice: boolean;
  number: number; next: (right: boolean | undefined, mastered?: boolean) => void; nextLabel: string;
  attempt: Attempt; setAttempt: (v: Attempt) => void;
}) {
  const styles = useStyles();
  const { topic, guess, previous } = attempt;
  const last = useMemo(() => {
    if (topic === undefined || previous === undefined) return;
    const old = interview(number, otherPath(topic), previous);
    if (old.review && old.reply) return { answer: old.reply.answer, review: old.review };
  }, [number, topic, previous]);
  const v = useMemo(() => interview(number, topic, guess), [number, topic, guess]);
  const { reply, review } = v;
  // На следующем шаге у тех же координат другая роль. Второй тап не отвечает за игрока.
  const lastPress = useRef(0);
  const lastTouch = useRef<number | undefined>(undefined);
  const repeat = useRef(false);
  // На медленном устройстве подготовка реплики сама может затянуться дольше двойного тапа.
  // Отсчитываем защиту с момента появления новых кнопок.
  useLayoutEffect(() => {
    lastPress.current = Date.now();
  }, [topic, guess]);
  const once = useCallback((act: () => void) => {
    if (repeat.current) {
      repeat.current = false;
      return;
    }
    const now = Date.now();
    if (now - lastPress.current < 320) return;
    lastPress.current = now;
    act();
  }, []);
  const choose = (i: Path) => once(() => setAttempt(topic === undefined ? { topic: i } : { ...attempt, guess: i }));
  const compare = () => {
    if (topic === undefined || !review || !reply) return;
    const alternative = otherPath(topic);
    once(() => setAttempt({ topic: alternative, previous: guess }));
  };
  const finish = () => once(() => next((last?.review ?? review)?.correct, !!last && review?.correct));
  const actions = (
    <View style={styles.actions} onTouchStart={event => {
      const start = event.timeStamp;
      const previous = lastTouch.current;
      repeat.current = previous !== undefined && start >= previous && start - previous < 360;
      lastTouch.current = start;
    }}>
      {review && topic !== undefined ? (
        <>
          {!last && !(practice && review.correct) && (
            <Button testID="interview-other" title={t.alternative} hint={v.topics[otherPath(topic)].question} kind="plain" onPress={compare} />
          )}
          <Button testID="interview-next" title={nextLabel} onPress={finish} />
        </>
      ) : paths.map(i => (
        <Button key={i} testID={reply ? `interview-guess-${i}` : `interview-topic-${i}`} kind="plain" onPress={() => choose(i)}
          title={reply ? v.pair[i].name : v.topics[i].question} hint={reply ? t.hint(v.pair[i].outOf10) : undefined} />
      ))}
    </View>
  );
  return (
    <Screen resetKey={`${number}:${topic}:${guess}`} footer={actions}>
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
            <H>{review.correct === undefined ? t.unclear : review.correct ? t.right : t.wrong}</H>
            <P>{reply.answer}</P>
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
  topic: { fontWeight: '700', fontSize: 15, lineHeight: 20, color: t.colors.accent },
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
