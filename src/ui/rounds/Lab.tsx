import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { play } from '@/audio/sounds';
import { T } from '@/i18n';
import type { QueueStep } from '@/state/briefing';
import { addSample, labTask, lastSamples, schedule, type Sample } from '@/state/lab';
import { Button, Card, H, Key, P, Screen } from '@/ui/components';
import { RoundButton } from './RoundButton';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';

const t = T.briefing.lab;

export function Lab({ number, next, nextLabel, step, update }: {
  number: number; next: (best: boolean, mastered?: boolean) => void; nextLabel: string;
  step: QueueStep; update: (step: QueueStep) => void;
}) {
  const { samples, target, best } = useMemo(() => labTask(number), [number]);
  const { order, first, checked } = step;
  const setOrder = (value: readonly number[]) => {
    if (value.length === order.length) return;
    play(value.length > order.length ? 'tubes' : 'tap');
    update({ ...step, order: value });
  };
  const [show, setShow] = useState(false);
  const styles = useStyles();
  const plan = schedule(samples, order);
  const { free, end, rows } = plan;
  const last = lastSamples(plan);
  const complete = rows.length === samples.length;
  const success = end <= target;
  const late = samples.some(b => b.ready > 0);
  const label = (s: Sample) => t.names[s.name];
  const check = () => {
    if (!complete || checked) return;
    play('stamp');
    update({ ...step, first: first ?? success, checked: true });
  };
  const replay = () => {
    setShow(false);
    update({ order: [], checked: false, first });
  };
  const footer = checked ? (
    <>
      {!success && <RoundButton testID="lab-retry" kind="plain" title={t.retry} onPress={replay} />}
      <RoundButton testID="lab-next" title={nextLabel} onPress={() => next(first ?? success, success)} />
    </>
  ) : (
    <>
      {order.length > 0 && (
        <View style={styles.between} accessibilityLiveRegion="polite">
          <Text testID="lab-order" style={styles.sequence}>{t.sequence(order.map(i => label(samples[i])))}</Text>
          <Text testID="lab-total" style={[styles.sequence, !success && styles.over]}>{T.common.minutes(end)}</Text>
        </View>
      )}
      <View style={styles.actions}>
        <View style={styles.half}><Button testID="lab-undo" title={t.undo} disabled={!order.length} kind="plain" onPress={() => setOrder(order.slice(0, -1))} /></View>
        <View style={styles.half}><RoundButton testID="lab-check" title={t.check} disabled={!complete} onPress={check} /></View>
      </View>
    </>
  );

  return (
    <Screen footer={footer} resetKey={checked ? 'result' : 'choose'}>
      {checked && last.length > 0 ? (
        <>
          <View testID="lab-result" style={styles.gap}>
            <H>{show ? t.solution : success ? t.done(end) : t.lateBy(end - target)}</H>
            <P>{show ? t.done(target) : t.last(last.map(i => label(samples[i])), end)}</P>
          </View>
          <Timeline samples={samples} order={show ? best : order} target={target} whole={Math.max(end, target)} />
          {!success && (
            <>
              <Button testID="lab-solution" kind="plain" title={show ? t.tryAgain : t.review} onPress={() => setShow(!show)} />
            </>
          )}
        </>
      ) : (
        <>
          <View style={styles.gap}>
            <H>{t.title(target)}</H>
            <P muted>{t.rules}</P>
            {first !== undefined && <Text testID="lab-practice" style={styles.now}>{T.briefing.training}</Text>}
            {late && <P muted>{t.late}</P>}
          </View>
          <Text style={styles.now} testID="lab-clock">{!order.length ? t.pick : t.now(free)}</Text>
          <View style={styles.gap}>
            {samples.map((s, i) => {
              const slot = order.indexOf(i);
              const row = rows[slot];
              const title = slot < 0 ? label(s) : t.order(slot + 1, label(s));
              return (
                <Key key={i} testID={`lab-${i}`} accessibilityRole="button" disabled={!!row} aria-disabled={!!row}
                  face={[styles.sample, row && styles.added]} radius={styles.sample.borderRadius}
                  style={row && styles.locked} onPress={() => setOrder(addSample(order, i))}>
                  <View style={styles.between}>
                    <Text style={styles.job}>{title}</Text>
                    {row && <Text style={styles.ready}>{t.ready(row.result)}</Text>}
                  </View>
                  <Text style={styles.times}>{t.cost(s.work, s.lab)}</Text>
                  {s.ready > 0 && <Text style={styles.ready}>{row?.wait ? t.waiting(row.wait) : t.arrival(s.ready)}</Text>}
                </Key>
              );
            })}
          </View>
          {!!order.length && <P testID="lab-forecast">{complete ? t.done(end) : t.sofar(end)}</P>}
        </>
      )}
    </Screen>
  );
}

function Timeline({ samples, order, target, whole }: { samples: Sample[]; order: readonly number[]; target: number; whole: number }) {
  const styles = useStyles();
  const { rows } = schedule(samples, order);
  return (
    <Card>
      <Text testID="lab-scale" style={styles.job}>{t.scale(target, whole)}</Text>
      <Text style={styles.top}>{t.legend}</Text>
      {rows.map((r, k) => {
        const job = samples[r.i];
        return (
          <View key={r.i} style={styles.gap}>
            <View style={styles.between}>
              <Text style={styles.job}>{t.order(k + 1, t.names[job.name])}</Text>
              <Text style={[styles.value, r.result > target && styles.over]}>{t.ready(r.result)}</Text>
            </View>
            <View style={styles.track} aria-hidden>
              <View style={{ flex: r.start }} />
              <View style={[styles.work, { flex: job.work }]} />
              <View testID={`lab-work-${r.i}`} style={[styles.lab, { flex: job.lab }]} />
              <View style={{ flex: whole - r.result }} />
              <View testID={`lab-limit-${r.i}`} style={[styles.limit, { left: `${100 * target / whole}%` }]} />
            </View>
            <Text style={styles.info}>{t.cost(job.work, job.lab)}</Text>
            {r.wait > 0 && <Text style={styles.over}>{t.waiting(r.wait)}</Text>}
          </View>
        );
      })}
    </Card>
  );
}

const useStyles = makeStyles(t => ({
  gap: { gap: space.s },
  half: { flex: 1 },
  sequence: { color: t.colors.accent, fontWeight: '700', fontSize: 15, textAlign: 'center' },
  sample: { paddingHorizontal: space.m, paddingVertical: space.s, borderRadius: t.shape.radius + 2, minHeight: 62, justifyContent: 'center', gap: space.xs },
  added: { backgroundColor: t.colors.accentSoft, borderColor: t.colors.accent, borderTopColor: t.colors.accent },
  locked: { opacity: 1, backgroundColor: t.colors.bg },
  ready: { color: t.colors.accent, fontSize: 14 },
  times: { color: t.colors.ink, fontSize: 14 },
  actions: { flexDirection: 'row', gap: space.m },
  now: { fontWeight: '700', color: t.colors.accent, fontSize: 16 },
  top: { fontSize: 14, lineHeight: 19, color: t.colors.muted },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s, flexWrap: 'wrap' },
  job: { color: t.colors.ink, fontWeight: '700', fontSize: 16 },
  value: { color: t.colors.ink, fontSize: 14 },
  over: { color: t.colors.red, fontWeight: '700' },
  info: { fontSize: 13, color: t.colors.muted },
  track: { flexDirection: 'row', height: 12, borderRadius: 3, backgroundColor: t.colors.line, marginVertical: 2 },
  limit: { position: 'absolute', width: 2, marginLeft: -2, top: -3, bottom: -3, backgroundColor: t.colors.ink },
  work: { backgroundColor: t.colors.accent },
  lab: { backgroundColor: t.colors.green },
}));
