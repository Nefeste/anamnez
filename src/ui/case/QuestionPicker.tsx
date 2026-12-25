// Большой список поверх беседы. Под ним остаются прежняя вкладка, ответы и назначения.
import { useRef, useState } from 'react';
import { type GestureResponderEvent, Pressable, View } from 'react-native';
import { T } from '@/i18n';
import { examTerm, lifeHistory, type VisitView } from '@/state/caseView';
import { Button, H, P, Sheet } from '@/ui/components';
import { RowIcon } from '@/ui/RowIcon';
import { examIcon } from '@/ui/itemIcons';
import { Text, TextInput } from '@/ui/text';
import { makeStyles, space, touch } from '@/ui/theme';
import { questionsFor } from './guidance';
import { useViewerBack } from './viewerBack';

export function QuestionPicker({ v, ids, rest, restOpen, close, ask }: {
  v: VisitView; ids: readonly string[]; rest: readonly string[]; restOpen: boolean;
  close: () => void; ask: (id: string, event: GestureResponderEvent) => void;
}) {
  const t = T.choices;
  const patient = T.spikes.patient;
  const [all, include] = useState(restOpen);
  const [query, change] = useState('');
  const [info, explain] = useState<string>();
  const sent = useRef(false);
  useViewerBack(true, close);
  const styles = useStyles();
  const rows = questionsFor(v, all ? [...ids, ...rest] : ids, query);
  const parts = [
    { title: T.spikes.talk.aboutComplaints, list: rows.filter(r => !lifeHistory(r.id)) },
    { title: T.spikes.talk.aboutLife, list: rows.filter(r => lifeHistory(r.id)) },
  ];
  const choose = (id: string, event: GestureResponderEvent) => {
    if (sent.current || v.unavailable[id] || v.done.includes(id)) return;
    sent.current = true;
    close();
    ask(id, event);
  };
  const more = (id: string) => explain(id === info ? undefined : id);
  return (
    <Sheet visible onClose={close} closeTitle={T.spikes.talk.returnToChat} testID="question-picker">
      <H>{t.available}</H>
      {v.pending[0] && <P testID="question-deadline">{v.pending.length === 1 ? t.due(v.pending[0].at) : t.dueMany(patient.pendingTimes(v.pending))}</P>}
      <View style={styles.search}>
        <TextInput testID="question-search" value={query} placeholder={t.find} accessibilityLabel={t.find}
          autoCorrect={false} returnKeyType="search"
          onChangeText={value => { change(value); explain(undefined); }} style={styles.query} />
        {!!query && <Pressable testID="question-clear" accessibilityRole="button" accessibilityLabel={t.clear}
          onPress={() => { change(''); explain(undefined); }} style={({ pressed }) => [styles.clear, pressed && styles.pressed]}>
          <Text style={styles.clearMark}>×</Text>
        </Pressable>}
      </View>
      {parts.map(({ title, list }) => list.length ? (
        <View key={title} style={styles.section}>
          <Text style={styles.label}>{title}</Text>
          {list.map(row => (
            <View key={row.id}>
              <Pressable testID={`choose-${row.id}`} accessibilityRole="button" disabled={!!row.why}
                accessibilityHint={row.why ?? T.spikes.talk.helpHint} accessibilityActions={[{ name: 'longpress', label: patient.whatIsIt }]}
                onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'longpress') more(row.id); }}
                onPress={e => choose(row.id, e)} onLongPress={() => more(row.id)}
                style={({ pressed }) => [styles.option, !!row.why && styles.off, pressed && styles.pressed]}>
                <RowIcon icon={examIcon(row.id)} state="unknown" size={20} />
                <Text style={styles.question}>{row.title}</Text>
                <Text style={styles.cost}>{patient.cost(row.min, row.cost)}</Text>
              </Pressable>
              {!!row.why && <P muted>{row.why}</P>}
              {info === row.id && <View style={styles.hint} testID="question-about">
                {examTerm(row.id).text.map((line, i) => <P key={i}>{line}</P>)}
              </View>}
            </View>
          ))}
        </View>
      ) : null)}
      {!rows.length && <P testID="question-empty">{query.trim() ? t.noMatch : t.empty}</P>}
      {!all && rest.some(id => !v.done.includes(id)) && (
        <Button testID="more-questions" title={t.rest} kind="plain" onPress={() => include(true)} />
      )}
    </Sheet>
  );
}

const useStyles = makeStyles(t => ({
  search: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  query: { flex: 1, minWidth: 0, minHeight: touch, borderWidth: 1, borderColor: t.colors.line, borderRadius: t.shape.radius,
    paddingHorizontal: space.m, backgroundColor: t.colors.bg, fontSize: 16, color: t.colors.ink },
  clear: { width: touch, flexShrink: 0, minHeight: touch, alignItems: 'center', justifyContent: 'center' },
  clearMark: { color: t.colors.accent, fontSize: 24 },
  section: { gap: space.s },
  label: { color: t.colors.muted, fontWeight: '600', fontSize: 14 },
  option: { flexDirection: 'row', gap: space.s, alignItems: 'center', backgroundColor: t.colors.bg, minHeight: touch,
    borderRadius: t.shape.radius, paddingHorizontal: space.m, paddingVertical: space.s },
  question: { flex: 1, color: t.colors.ink, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  cost: { color: t.colors.muted, fontSize: 13, fontFamily: t.fonts.mono },
  hint: { padding: space.m, gap: space.s, backgroundColor: t.colors.accentSoft, borderRadius: t.shape.radius },
  pressed: { opacity: 0.65 },
  off: { opacity: 0.5 },
}));
