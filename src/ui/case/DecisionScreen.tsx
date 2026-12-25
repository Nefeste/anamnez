// Решение по пациенту — отдельный экран в два шага (09-game-design.md §5): сначала диагноз,
// потом лечение и место. На одной вкладке с осмотром это было тесно (отзыв на 0.0.5).
// Выбор — черновик приёма: можно вернуться, дообследовать и продолжить. Лечение — листом назначений (вопросы 34 и 45,
// 0.6.0): сверху — выбор при поставленном диагнозе, остальное — группами, свёрнуто, с поиском по названию; галочки, как в
// бланке направления; место лечения — внизу листа и в закреплённой сводке.
import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, View } from 'react-native';
import { Text, TextInput } from '../text';
import { play } from '@/audio/sounds';
import { T } from '@/i18n';
import { conditionTerm, type TermInfo, treatmentTerm, type VisitView } from '@/state/caseView';
import { matchesQuery } from '@/state/encyclopedia';
import { estimateText, targetOf } from '@/state/replay';
import { Button, Card, H, P, Screen, Sheet } from '@/ui/components';
import { Icon } from '@/ui/Icon';
import { SYSTEM_ICONS } from '@/ui/iconShapes';
import { treatmentIcon } from '@/ui/itemIcons';
import { TermSheet } from '@/ui/TermSheet';
import { makeStyles, space, touch, useTheme } from '@/ui/theme';
import type { CaseActions } from './actions';
import { diagnosisChoices } from './diagnosisChoices';
import { CheckRow, SectionHead } from './FormRow';

type Step = 'diagnosis' | 'plan';

export function DecisionScreen({ view: v, actions }: { view: VisitView; actions: CaseActions }) {
  const styles = useStyles();
  const theme = useTheme();
  const [step, setStep] = useState<Step>('diagnosis');
  const [term, setTerm] = useState<TermInfo | null>(null);
  // лист назначений: раскрытые группы («Выбор при этом диагнозе» — раскрыт, пока его не свернули) и поиск
  const [opened, setOpened] = useState<string[]>([]);
  const isOpen = (key: string) => opened.includes(key) !== (key === 'suggested');
  const toggle = (key: string) => setOpened(opened.includes(key) ? opened.filter(k => k !== key) : [...opened, key]);
  const [diagnosisQuery, setDiagnosisQuery] = useState('');
  const [query, setQuery] = useState('');
  const [where, showWhere] = useState(false);
  const t = T.spikes.patient;
  const d = T.spikes.decision;

  if (v.decision) {
    return (
      <Screen footer={<Button testID="decision-to-outcome" title={d.toOutcome} onPress={() => router.replace(actions.routes.outcome)} />}>
        <Card>
          <H>{d.finished}</H>
          <P>{v.decision.outcome}</P>
        </Card>
      </Screen>
    );
  }

  const done = () => {
    actions.finish();
    play('stamp');
    router.replace(actions.routes.outcome);
  };

  const choices = diagnosisChoices(v, diagnosisQuery);
  const chooseDiagnosis = (id: string) => {
    Keyboard.dismiss();
    actions.chooseDiagnosis(id);
  };
  const top = new Set(v.suggested.map(x => x.id));
  // «Выбор при этом диагнозе» — теми же группами и в том же порядке, что весь лист (часть 101, ответ владельца на вопрос 68):
  // порядок от диагноза не зависит и не подсказывает, а длинный лист читается быстрее
  const topGroups = v.treatmentGroups.map(g => ({ ...g, items: g.items.filter(x => top.has(x.id)) })).filter(g => g.items.length > 0);
  const rest = v.treatmentGroups.map(g => ({ ...g, items: g.items.filter(x => !top.has(x.id)) })).filter(g => g.items.length > 0);
  const found = query.trim() ? v.treatments.filter(x => matchesQuery(query, x.name)) : undefined;
  const chosen = (items: VisitView['treatments']) => items.filter(x => v.draft.treatments.includes(x.id)).length;
  // строка листа — с галочкой; противопоказание, о котором врач знает, и почему здесь не назначить — под названием
  const txRow = (x: VisitView['treatments'][number]) => (
    <CheckRow key={x.id} testID={`tx-${x.id}`} title={x.name} hint={x.warning} on={v.draft.treatments.includes(x.id)}
      disabled={x.locked || (x.disabled && !v.draft.treatments.includes(x.id))} onPress={() => actions.toggleTreatment(x.id)}
      onInfo={() => setTerm(treatmentTerm(x.id))} infoLabel={t.whatIsIt} indent={!found}
      icon={{ icon: treatmentIcon(x.id), state: v.draft.treatments.includes(x.id) ? 'chosen' : 'off' }} />
  );

  const setting = v.settings.find(o => o.key === v.draft.setting)?.title ?? t.setting[v.draft.setting];
  const places = (quick: boolean) => v.settings.map(o => (
    <CheckRow key={o.key} radio testID={`${quick ? 'quick-setting' : 'setting'}-${o.key}`} title={o.title} hint={o.hint}
      on={v.draft.setting === o.key} disabled={o.disabled} onPress={() => {
        actions.chooseSetting(o.key);
        if (quick) showWhere(false);
      }} />
  ));
  const aim = v.previousVisit && v.replayAim && targetOf(v.replayAim, v.previousVisit, v);
  const choice = v.draftDiagnosisName && (v.draftEstimate
    ? T.daily.withEstimate(v.draftDiagnosisName, T.daily.percent(v.draftEstimate)) : v.draftDiagnosisName);
  const footer = step === 'diagnosis'
    ? <Button testID="decision-to-plan" title={d.toPlan} hint={choice ? T.choices.chosen(choice) : d.needDiagnosis} disabled={!v.draft.diagnosis} onPress={() => setStep('plan')} />
    : (
      <>
        <Pressable testID="edit-setting" accessibilityRole="button" aria-expanded={where}
          accessibilityLabel={T.review.selected(setting)} accessibilityHint={T.review.edit}
          onPress={() => showWhere(true)} style={({ pressed }) => [styles.where, pressed && styles.wherePressed]}>
          <Text style={styles.place}>{setting}</Text>
          <Text style={styles.edit}>{T.review.edit}</Text>
        </Pressable>
        <Button testID="visit-finish" title={t.finish} hint={T.review.prescription(v.draft.treatments.length)} onPress={done} />
      </>
    );

  return (
    <Screen resetKey={step} footer={footer} keyboardShouldPersistTaps={step === 'diagnosis' ? 'handled' : undefined}>
      <Card>
        <Text style={styles.label}>{step === 'diagnosis' ? d.stepDiagnosis : d.stepPlan}</Text>
        <H>{v.title}</H>
        {aim && <Text testID="decision-goal" style={styles.focus}>{T.daily.goal(aim)}</Text>}
        {step === 'plan' && (
          <>
            <P testID="decision-diagnosis">{d.diagnosis(v.draftDiagnosisName ?? '')}</P>
            {v.draftEstimate && <P testID="decision-estimate">{estimateText(v.draftEstimate)}</P>}
            <Button kind="plain" testID="decision-change" title={d.change} onPress={() => setStep('diagnosis')} />
          </>
        )}
      </Card>

      {step === 'diagnosis' ? (
        <>
          <View style={styles.find}>
            <TextInput testID="dx-search" value={diagnosisQuery} onChangeText={setDiagnosisQuery}
              placeholder={d.findDiagnosis} accessibilityLabel={d.findDiagnosis} autoCorrect={false} returnKeyType="search"
              style={[styles.search, styles.field]} />
            {!!diagnosisQuery && (
              <Pressable testID="dx-clear" accessibilityRole="button" accessibilityLabel={T.choices.clear}
                onPress={() => setDiagnosisQuery('')} style={({ pressed }) => [styles.clear, pressed && styles.wherePressed]}>
                <Text style={styles.cross}>×</Text>
              </Pressable>
            )}
          </View>
          {diagnosisQuery.trim() && !choices.row.length && !choices.hints.length && !choices.groups.length
            ? <P testID="dx-empty" muted>{d.noMatch}</P> : null}
          {/* дифференциальный ряд игрока (spec 2026-10-differential) — первым: из него и выбирают */}
          {choices.row.length > 0 && (
            <Card testID="decision-row">
              <Text style={styles.label}>{T.spikes.differential.fromRow}</Text>
              <P muted>{choices.row[0]?.estimate ? T.daily.estimateHelp : T.choices.choose}</P>
              {choices.row.map(h => (
                <CheckRow key={h.id} radio testID={`row-${h.id}`} on={v.draft.diagnosis === h.id}
                  titleTestID={`dx-${h.id}`} onInfo={() => setTerm(conditionTerm(h.id))} infoLabel={t.whatIsIt}
                  title={h.name} hint={h.estimate ? estimateText(h.estimate) : h.outOf10 !== undefined ? t.outOf10(h.outOf10) : h.word}
                  onPress={() => chooseDiagnosis(h.id)} />
              ))}
            </Card>
          )}
          {choices.hints.length > 0 && (
            <Card>
              <Text style={styles.label}>{d.likely}</Text>
              {!choices.row.length && <P muted>{choices.hints[0]?.estimate ? T.daily.estimateHelp : T.choices.choose}</P>}
              {choices.hints.map(h => (
                <CheckRow key={h.id} radio testID={`hint-${h.id}`} on={v.draft.diagnosis === h.id}
                  titleTestID={`dx-${h.id}`} onInfo={() => setTerm(conditionTerm(h.id))} infoLabel={t.whatIsIt}
                  title={h.name} hint={h.estimate ? estimateText(h.estimate) : h.word ?? t.outOf10(h.outOf10)} onPress={() => chooseDiagnosis(h.id)} />
              ))}
            </Card>
          )}
          {choices.groups.map(g => (
            <Card key={g.key}>
              {/* группа — со значком, как плитки «Своих больных» в настройках (0.5.20) */}
              <View style={styles.groupHead}>
                <Icon shape={SYSTEM_ICONS[g.key]} size={22} color={theme.colors.muted} />
                <Text style={[styles.label, styles.groupLabel]}>{g.title}</Text>
              </View>
              {g.items.map(c => (
                <CheckRow key={c.id} radio testID={`dx-${c.id}`} on={v.draft.diagnosis === c.id} title={c.name}
                  onPress={() => chooseDiagnosis(c.id)} onInfo={() => setTerm(conditionTerm(c.id))} infoLabel={t.whatIsIt} />
              ))}
            </Card>
          ))}
        </>
      ) : (
        <>
          <TextInput testID="tx-search" value={query} onChangeText={setQuery} placeholder={d.search} autoCorrect={false} returnKeyType="search"
            clearButtonMode="while-editing" style={styles.search} />
          {found ? (found.length > 0 ? found.map(txRow) : <P muted>{d.nothing}</P>) : (
            <>
              {v.suggested.length > 0 && (
                <View testID="tx-suggested" style={styles.sheet}>
                  <SectionHead testID="tx-sec-suggested" title={d.suggested} state={d.sheetState(chosen(v.suggested), v.suggested.length)}
                    marked={chosen(v.suggested) > 0} open={isOpen('suggested')} onPress={() => toggle('suggested')} />
                  {isOpen('suggested') && (
                    <>
                      <P muted>{d.suggestedNote}</P>
                      {topGroups.map(g => (
                        <View key={g.key} testID={`tx-top-${g.key}`} style={styles.sheet}>
                          <Text style={styles.group}>{g.title}</Text>
                          {g.items.map(txRow)}
                        </View>
                      ))}
                    </>
                  )}
                </View>
              )}
              {rest.map(g => (
                <View key={g.key} style={styles.sheet}>
                  <SectionHead testID={`tx-sec-${g.key}`} title={g.title} state={d.sheetState(chosen(g.items), g.items.length)} marked={chosen(g.items) > 0}
                    open={isOpen(g.key)} onPress={() => toggle(g.key)} />
                  {isOpen(g.key) && g.items.map(txRow)}
                </View>
              ))}
            </>
          )}
          {/* место лечения — внизу листа, одно из нескольких; столбиком: в ряд «В стационар» рвётся посреди слова */}
          <View style={styles.sheet}>
            <Text style={styles.label}>{t.settingLabel}</Text>
            {places(false)}
          </View>
        </>
      )}

      {where && (
        <Sheet testID="where-sheet" visible onClose={() => showWhere(false)} closeTitle={T.review.return}>
          <H>{T.review.plan}</H>
          <P muted>{T.review.planAdvice}</P>
          {places(true)}
        </Sheet>
      )}
      <TermSheet term={term} onClose={() => setTerm(null)} label={t.whatIsIt} closeTitle={t.gotIt} />
    </Screen>
  );
}

const useStyles = makeStyles(t => ({
  where: { minHeight: touch, paddingVertical: space.xs, paddingHorizontal: space.m, gap: space.s,
    flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: t.shape.radius,
    backgroundColor: t.colors.accentSoft, borderColor: t.colors.edge },
  wherePressed: { opacity: 0.7 },
  place: { flex: 1, color: t.colors.ink, fontSize: 15, fontWeight: '700' },
  edit: { color: t.colors.accent, fontSize: 15, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '700', letterSpacing: 1.2, color: t.colors.muted, textTransform: 'uppercase', marginTop: space.s },
  sheet: { gap: space.s },
  // подзаголовок группы внутри «Выбор при этом диагнозе» (часть 101)
  group: { fontSize: 13, fontWeight: '700', color: t.colors.muted, marginTop: space.xs },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: space.s, marginTop: space.s },
  groupLabel: { flex: 1, marginTop: 0 },
  focus: { fontWeight: '700', fontSize: 15, color: t.colors.accent },
  find: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  field: { flex: 1, minWidth: 0 },
  clear: { width: touch, minHeight: touch, justifyContent: 'center', alignItems: 'center',
    borderRadius: t.shape.radius, backgroundColor: t.colors.accentSoft },
  cross: { color: t.colors.accent, fontSize: 24 },
  search: {
    minHeight: touch,
    backgroundColor: t.colors.card,
    borderRadius: t.shape.radius,
    borderWidth: 1,
    borderColor: t.colors.line,
    paddingHorizontal: space.l,
    fontSize: 16,
    color: t.colors.ink,
  },
}));
