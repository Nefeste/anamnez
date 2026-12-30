import { useMemo, useState } from 'react';
import { View } from 'react-native';
import { play } from '@/audio/sounds';
import { T } from '@/i18n';
import { promoteSample, undoSample, type QueueStep } from '@/state/briefing';
import { addSample, independentPlan, labRound, lastSamples, projection, type LabRound, type Programme, type Sample } from '@/state/lab';
import { Button, Card, H, P, Screen } from '@/ui/components';
import { playResult, Sweep, useSweep } from './Resolution';
import { RoundButton, RoundKey } from './RoundButton';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';

const t = T.briefing.lab;

export function previewLab(n: number, next: string) {
  const { samples, single, priority } = labRound(n);
  const ready = samples.filter(s => s.ready > 0).length;
  const p = t.later;
  const rule = n === 4 ? p.pause : n === 9 ? p.fourUrgent : n === 8 ? p.four : single && priority ? p.both
    : priority ? (ready ? p.incoming : p.priority) : single ? (ready ? p.serialDelivery : p.single)
    : ready > 1 ? p.two : ready ? p.arrival : p.parallel;
  return t.preview(next, rule);
}

export function labResult(n: number, calculated: boolean) {
  const task = labRound(n);
  const kind = task.priority ? t.met : task.single ? t.machine : n === 1 ? t.together
    : task.samples.some(s => s.ready) ? t.shipment : t.modes.common;
  return t.summary(kind, task.target, independentPlan(n, 'course') ? calculated : undefined);
}

export function Lab({ number, programme, next, nextLabel, step, update, practice, calculated, calculate }: {
  practice: boolean;
  calculated: boolean;
  calculate: () => void;
  programme: Programme;
  number: number; next: (best: boolean, mastered?: boolean) => void; nextLabel: string;
  step: QueueStep; update: (step: QueueStep) => void;
}) {
  const task = useMemo(() => labRound(number, programme), [number, programme]);
  const { samples, target, best, single, priority } = task;
  const { order, first, checked } = step;
  const choose = (index: number, slot: number) => {
    const value = slot >= 0 ? promoteSample(step, slot, samples.length)
      : { ...step, order: addSample(order, index, samples.length) };
    if (value === step) return;
    play('tubes');
    update(value);
  };
  const [show, setShow] = useState(false);
  const styles = useStyles();
  const plan = projection(task, order);
  const { free, end, rows, success, miss } = plan;
  const last = lastSamples(plan);
  const complete = rows.length === samples.length;
  const four = samples.length === 4;
  const advanced = independentPlan(number, programme);
  // Оставляем порядок видимым, пока игрок сам оценивает план. Расчёт доступен без потери очка.
  const manual = advanced && !calculated && !practice && first === undefined;
  const late = samples.some(b => b.ready > 0);
  const label = (s: Sample) => t.names[s.name];
  const name = priority ? label(samples[priority.index]) : '';
  const urgent = priority && rows.find(r => r.i === priority.index);
  const stage = single ? t.modes.single : priority ? t.modes.urgent : late ? t.modes.delivery : t.modes.common;
  const check = () => {
    if (!complete || checked) return;
    playResult(success);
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
          {!manual && <Text testID="lab-total" style={[styles.sequence, end > target && styles.over]}>{T.common.minutes(end)}</Text>}
        </View>
      )}
      {manual && <Button testID="lab-plan" kind="plain" title={t.plan} onPress={() => { play('tap'); calculate(); }} />}
      {calculated && !order.length && first === undefined && (
        <View testID="lab-plan-on" accessibilityLiveRegion="polite">
          <Text style={styles.now}>{t.planOn}</Text>
          <Text style={styles.times}>{t.planWhy}</Text>
        </View>
      )}
      {calculated && !!order.length && first === undefined && !miss && (
        <Text testID="lab-plan-saved" style={styles.top}>{t.withPlan}</Text>
      )}
      {!manual && !!miss && <Text testID="lab-priority-late" style={styles.over} accessibilityLiveRegion="polite">{t.missed(name, miss)}</Text>}
      <View style={styles.actions}>
        <View style={styles.half}><Button testID="lab-undo" title={t.undo} disabled={!order.length} kind="plain" onPress={() => { play('tap'); update(undoSample(step)); }} /></View>
        <View style={styles.half}><RoundButton testID="lab-check" title={t.check} disabled={!complete} onPress={check} /></View>
      </View>
    </>
  );

  return (
    <Screen footer={footer} resetKey={checked ? 'result' : 'choose'}>
      {checked && last.length > 0 ? (
        <>
          <View testID="lab-result" style={styles.gap}>
            <H>{show ? t.solution : miss ? t.missed(name, miss) : success ? t.done(end) : t.lateBy(end - target)}</H>
            <P>{show ? t.done(target) : miss ? t.missedDetail(end, target) : t.last(last.map(i => label(samples[i])), end)}</P>
            {!show && priority && urgent && <P>{t.personalResult(name, urgent.result, priority.deadline)}</P>}
          </View>
          <Timeline task={task} order={show ? best : order} whole={Math.max(end, target)} />
          {!success && (
            <>
              <Button testID="lab-solution" kind="plain" title={show ? t.tryAgain : t.review} onPress={() => setShow(!show)} />
            </>
          )}
        </>
      ) : (
        <>
          <View style={styles.header}>
            <Text style={styles.now} testID="lab-mode">{t.stage(number + 1, stage)}</Text>
            <H>{four ? t.four(target) : t.title(target)}</H>
            {!advanced && <P muted>{number < 2 ? t.rules : t.parallel}</P>}
            {advanced && !four && single && <P muted>{t.prepare}</P>}
            {priority && <Text testID="lab-priority" style={styles.priority}>{t.priority(name, priority.deadline)}</Text>}
            {first !== undefined && <Text testID="lab-practice" style={styles.now}>{T.briefing.training}</Text>}
            {late && !advanced && <P muted>{t.late}</P>}
            <Text style={styles.now} testID="lab-clock">{complete ? t.move : !order.length ? t.pick : manual ? t.nextPick(rows.length, samples.length) : four ? t.clockCompact(free) : t.now(free)}</Text>
          </View>
          <View style={four ? styles.header : styles.gap}>
            {samples.map((s, i) => {
              const slot = order.indexOf(i);
              const row = rows[slot];
              const deadline = priority?.index === i ? priority.deadline : undefined;
              const earlier = complete && slot > 0;
              const locked = !!row && !earlier;
              const title = slot < 0 ? label(s) : t.order(slot + 1, label(s));
              return (
                <RoundKey key={i} testID={`lab-${i}`} accessibilityRole="button" disabled={locked} aria-disabled={locked}
                  accessibilityHint={earlier ? t.moveHint : undefined}
                  face={[styles.sample, four && styles.tight, deadline !== undefined && styles.urgent, row && styles.added]} radius={styles.sample.borderRadius}
                  style={locked && styles.locked}
                  onPress={() => choose(i, slot)}>
                  <View style={styles.between}>
                    <Text style={styles.job}>{earlier ? t.movable(title) : title}</Text>
                    {row && !manual ? <Text style={[styles.ready, row.result > (deadline ?? target) && styles.over]}>{t.rowReady(row.result)}</Text>
                      : four && s.ready ? <Text style={styles.ready}>{t.delivered(s.ready)}</Text>
                      : deadline !== undefined && <Text style={styles.priority}>{t.due(deadline)}</Text>}
                  </View>
                  <Text style={styles.times}>{four ? t.compactCost(s.work, s.lab) : t.cost(s.work, s.lab)}</Text>
                  {!four && s.ready > 0 && <Text style={styles.ready}>{!manual && row?.wait ? t.waiting(row.wait) : t.arrival(s.ready)}</Text>}
                </RoundKey>
              );
            })}
          </View>
          {advanced && <P muted>{four && single ? t.single : single ? t.serialBrief : t.parallelBrief}</P>}
          {!manual && !!order.length && !miss && <P testID="lab-forecast">{complete ? t.done(end) : t.sofar(end)}</P>}
        </>
      )}
    </Screen>
  );
}

function Timeline({ task, order, whole }: { task: LabRound; order: readonly number[]; whole: number }) {
  const styles = useStyles();
  const { samples, target, priority, single } = task;
  const { rows } = projection(task, order);
  const sweep = useSweep(order);
  return (
    <Card>
      <Text testID="lab-scale" style={styles.job}>{t.scale(target, whole)}</Text>
      <Text style={styles.top}>{priority ? t.twoLimits(single) : single ? t.serialLegend : t.legend}</Text>
      {rows.map((r, k) => {
        const job = samples[r.i];
        const deadline = priority?.index === r.i ? priority.deadline : undefined;
        return (
          <View key={r.i} style={styles.gap}>
            <View style={styles.between}>
              <Text style={styles.job}>{t.order(k + 1, t.names[job.name])}</Text>
              <Text style={[styles.value, r.result > (deadline ?? target) && styles.over]}>{t.ready(r.result)}</Text>
            </View>
            <View style={[styles.track, deadline !== undefined && styles.timed]} aria-hidden>
              <View style={{ flex: r.start }} />
              <View style={[styles.work, { flex: job.work }]} />
              {!!r.queued && <View testID={`lab-wait-${r.i}`} style={[styles.queue, { flex: r.queued }]} />}
              <View testID={`lab-work-${r.i}`} style={[styles.lab, { flex: job.lab }]} />
              <View style={{ flex: whole - r.result }} />
              <Sweep time={sweep} row={r.i} />
              {deadline !== undefined && (
                <View testID="lab-deadline" style={[styles.deadline, { left: `${100 * deadline / whole}%` }]}>
                  <Text style={styles.minute}>{deadline}</Text>
                </View>
              )}
              <View testID={`lab-limit-${r.i}`} style={[styles.limit, { left: `${100 * target / whole}%` }]} />
            </View>
            <Text style={styles.info}>{t.cost(job.work, job.lab)}</Text>
            {deadline !== undefined && (
              <Text testID="lab-slack" style={[styles.priority, r.result > deadline && styles.over]}>{t.gap(deadline - r.result)}</Text>
            )}
            {!!r.queued && <Text style={styles.info}>{t.serialWait(r.queued)}</Text>}
            {r.wait > 0 && <Text style={styles.info}>{t.awaitDelivery(r.wait)}</Text>}
          </View>
        );
      })}
    </Card>
  );
}

const useStyles = makeStyles(t => ({
  gap: { gap: space.s },
  header: { gap: space.xs },
  tight: { minHeight: 50, paddingVertical: 5, gap: 2 },
  half: { flex: 1 },
  priority: { color: t.colors.accent, fontWeight: '700', fontSize: 15, lineHeight: 20 },
  urgent: { borderColor: t.colors.accent, borderLeftWidth: 4 },
  queue: { backgroundColor: t.colors.yellowText },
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
  timed: { marginTop: 29 },
  deadline: { position: 'absolute', top: -3, bottom: -3, marginLeft: -1, width: 2, backgroundColor: t.colors.ink },
  minute: { position: 'absolute', bottom: '100%', width: 36, left: -17, textAlign: 'center', color: t.colors.onAccent,
    backgroundColor: t.colors.accent, borderRadius: 5, fontWeight: '700', fontSize: 14, lineHeight: 20 },
  work: { backgroundColor: t.colors.chart },
  lab: { backgroundColor: t.colors.green },
}));
