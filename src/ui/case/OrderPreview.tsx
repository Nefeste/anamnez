// У одного пациента меняется только черновик направления. Процедуры
// начнутся после отдельного нажатия «Отправить».
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { T } from '@/i18n';
import { firstInLine, orderEstimate } from '@/state/orderEstimate';
import { Button, H, P, Sheet } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space, touch } from '@/ui/theme';

const t = T.choices;
type Times = ReturnType<typeof orderEstimate>;

function Summary({ times, full }: { times: Times; full?: boolean }) {
  const styles = useStyles();
  return (
    <>
      <Text style={styles.line} testID={full ? 'preview-free' : 'order-free'}>{t.release(t.timing(times.free, times.freeTomorrow))}</Text>
      {full && times.items.length > 1 && (
        <Text style={styles.line} testID="preview-first">{t.first(t.timing(times.first, times.firstTomorrow))}</Text>
      )}
      <Text style={styles.line} testID={full ? 'preview-last' : 'order-last'}>
        {(times.items.length > 1 ? t.last : t.ready)(t.timing(times.last, times.nextDay))}
      </Text>
    </>
  );
}

export function OrderPreview({ start, ids, cost, save }: {
  start: number; ids: string[]; cost: number; save: (ids: string[]) => void;
}) {
  const styles = useStyles();
  const current = orderEstimate(start, ids);
  const [draft, setDraft] = useState<string[]>();
  const close = () => setDraft(undefined);
  const editable = ids.length > 1;
  const times = draft ? orderEstimate(start, draft) : current;
  const changed = !!draft && draft.some((item, i) => item !== ids[i]);
  return (
    <>
      <Pressable testID="order-timing" accessibilityRole="button" aria-expanded={!!draft} onPress={() => setDraft(ids)}
        style={({ pressed }) => [styles.open, pressed && styles.pressed]}>
        <Text style={styles.strong} testID="order-sum">{t.marked(ids.length, T.common.rub(cost))}</Text>
        <Summary times={current} />
        <Text style={styles.action}>{editable ? t.details : t.one}</Text>
      </Pressable>
      {draft && (
        <Sheet visible resetKey={draft.join('|')} testID="preview-sheet" onClose={close} closeTitle={changed ? t.cancel : t.stay}>
          <H>{t.plan}</H>
          <View style={styles.summary}>
            <Summary times={times} full />
            <P>{t.future(times.elapsed)}</P>
            {changed && <Text testID="preview-difference" style={styles.action}>
              {t.preview(t.changed(times.earliest - current.earliest), t.changed(times.elapsed - current.elapsed))}
            </Text>}
          </View>
          {changed && (
            <Button testID="preview-apply" title={t.save} onPress={() => { save(draft); close(); }} />
          )}
          <P muted>{editable ? t.serial(times.procedure) : t.separate(times.procedure)}</P>
          {editable && !changed && <P>{t.planHint}</P>}
          {times.items.map((item, i) => (
            <View key={item.exam} style={styles.row}>
              <View style={styles.body}>
                <Text style={styles.title}>{t.position(i + 1, item.name)}</Text>
                <Text style={styles.line}>{t.ready(t.timing(item.ready, item.nextDay))}</Text>
              </View>
              {i > 0 && (
                <Pressable testID={`preview-first-${item.exam}`} accessibilityRole="button" accessibilityLabel={t.startA11y(item.name)}
                  onPress={() => setDraft(firstInLine(draft, item.exam))}
                  style={({ pressed }) => [styles.button, pressed && styles.pressed]}>
                  <Text style={styles.action}>{t.start}</Text>
                </Pressable>
              )}
            </View>
          ))}
        </Sheet>
      )}
    </>
  );
}

const useStyles = makeStyles(t => ({
  open: { minHeight: touch, justifyContent: 'center', alignItems: 'flex-start' },
  line: { fontSize: 13, lineHeight: 18, color: t.colors.ink },
  strong: { fontSize: 13, fontWeight: '700', color: t.colors.ink },
  title: { fontSize: 15, fontWeight: '700', color: t.colors.ink },
  action: { color: t.colors.accent, fontWeight: '700', fontSize: 14 },
  pressed: { opacity: 0.7 },
  summary: { gap: space.xs, padding: space.m, backgroundColor: t.colors.accentSoft, borderRadius: t.shape.radius },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: space.xs, gap: space.m },
  body: { flex: 1, gap: space.xs },
  button: { justifyContent: 'center', alignItems: 'center', minHeight: touch, paddingHorizontal: space.s,
    borderRadius: t.shape.radius, borderColor: t.colors.accent, borderWidth: 1 },
}));
