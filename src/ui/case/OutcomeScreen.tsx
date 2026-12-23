// Итог приёма и разбор (09-game-design.md §5): что было на самом деле, что было дальше,
// оценки по категориям, затем разбор. Главная кнопка — внизу, под большим пальцем: у
// прототипа «Следующий пациент», у смены — к очереди или к итогам дня.
import { useState } from 'react';
import { View } from 'react-native';
import { Text } from '../text';
import { db } from '@/content';
import { T } from '@/i18n';
import type { VisitView } from '@/state/caseView';
import { expenses } from '@/state/expenses';
import { article } from '@/state/encyclopedia';
import { AchievementLine, Button, Card, H, P, Screen, Sheet, Urgency } from '@/ui/components';
import { openArticle } from '@/ui/encyclopedia';
import { Loading } from '@/ui/Loading';
import { makeStyles, space, type Theme, useTheme } from '@/ui/theme';
import type { FooterAction } from './actions';
import { CaseImagesContext } from './caseImages';
import { ResultPicture } from './ResultPicture';
import { turningPoint } from './turn';

function points(x: number) {
  return String(Math.round(x * 10000) / 10000).replace('.', ',');
}

function Bill({ view }: { view: VisitView }) {
  const [open, setOpen] = useState(false);
  const styles = useStyles();
  const t = T.spikes.patient;
  const info = expenses(view);
  if (!info) return null;
  const { grade, total, reference, limits, rows } = info;
  const timeAndMoney = t.billLine(view.minutesSpent, T.common.rub(view.money));
  return (
    <>
      <Button testID="visit-bill" kind="plain" title={t.bill(grade)} onPress={() => setOpen(true)}
        hint={`${timeAndMoney}\n${t.billScore(points(total), points(Math.round(limits.a * 100) / 100))}`} />
      {open && (
        <Sheet testID="visit-bill-sheet" visible onClose={() => setOpen(false)} closeTitle={t.caseBack}>
          <H>{t.billTitle}</H>
          <View style={[styles.point, styles.pointOn]}>
            <Text style={styles.step}>{view.byDoctor ? t.billDoctor : t.billYou}</Text>
            <P>{timeAndMoney}</P>
            <P>{t.billPoints(points(total))}</P>
          </View>
          <View style={styles.point}>
            <Text style={styles.step}>{t.billPeer}</Text>
            <P>{t.billLine(reference.minutes, T.common.rub(reference.money))}</P>
            <P>{t.billPoints(points(reference.cost))}</P>
          </View>
          <P>{t.billBase}</P>
          <Text style={styles.step}>{t.billScale(points(limits.a), points(limits.b), points(limits.c))}</Text>
          <P muted>{t.billAbout}</P>
          {rows.length > 0 && <Text style={styles.label}>{t.billList}</Text>}
          {rows.map((r, i) => (
            <View key={i} style={styles.point}>
              <Text style={styles.step}>{r.name}</Text>
              <P>{t.billExam(points(r.cost), T.common.rub(r.money))}</P>
            </View>
          ))}
        </Sheet>
      )}
    </>
  );
}

/** Показываем раздел целиком, с условиями и пометками. Не подбираем схему за игрока. */
function CheckPlan({ result: x }: { result: NonNullable<VisitView['decision']> }) {
  const [open, setOpen] = useState(false);
  const styles = useStyles();
  const t = T.spikes.patient;
  const section = open ? article(db, x.truth)?.blocks.find(b => b.key === 'treatment') : undefined;
  return (
    <>
      <Button testID="visit-plan" kind="plain" title={t.learnPlan}
        hint={x.diagnosis === x.truth ? x.truthName : t.wrongPlanTip} onPress={() => setOpen(true)} />
      {open && (
        <Sheet testID="visit-plan-sheet" visible onClose={() => setOpen(false)} closeTitle={t.caseBack}>
          <H>{t.yourPlan}</H>
          <View style={[styles.point, styles.pointOn]}>
            {x.plan.length === 0 ? <P>{t.noTreatment}</P> : x.plan.map((p, i) => <P key={i}>{`${p.name} — ${p.role}`}</P>)}
            <Text style={styles.step}>{t.note.noCure}</Text>
          </View>
          <H>{t.fromArticle(x.truthName)}</H>
          <P muted>{t.checkRole}</P>
          {section?.rows?.map((r, i) => (
            <View key={i} style={styles.point}>
              <Text style={styles.step}>{r.label}</Text>
              {r.refs.map((a, j) => <P key={j}>{a.note ? `${a.title} · ${a.note}` : a.title}</P>)}
            </View>
          ))}
        </Sheet>
      )}
    </>
  );
}

function VisitPath({ result: x }: { result: NonNullable<VisitView['decision']> }) {
  const [open, setOpen] = useState(false);
  const styles = useStyles();
  const t = T.spikes.patient;
  const chosen = db.conditions[x.diagnosis]?.name.ru;
  if (!chosen || !x.timeline.length) return null;
  const turn = turningPoint(x.timeline);
  const hint = turn ? t.caseTurn(turn.label, x.diagnosis === x.truth ? t.sameCase : turn.column === 'chosen' ? t.givenCase : t.realCase, turn.before, turn.after)
    : x.timeline.length === 1 ? t.firstOnly : t.caseSame;
  return (
    <>
      <Button testID="visit-path" kind="plain" title={t.showTurns} hint={hint} onPress={() => setOpen(true)} />
      {open && (
        <Sheet testID="visit-path-sheet" visible onClose={() => setOpen(false)} closeTitle={t.caseBack}>
          <H>{t.caseTurns}</H>
          <P muted>{t.caseScale}</P>
          {x.timeline.map((p, i) => (
            <View key={i} style={[styles.point, turn?.index === i && styles.pointOn]}>
              <Text style={styles.step}>{t.casePoint(i + 1, p.label)}</Text>
              <P>{t.caseValue(chosen, p.chosen)}</P>
              {x.diagnosis !== x.truth && <P>{t.caseValue(x.truthName, p.truth)}</P>}
            </View>
          ))}
        </Sheet>
      )}
    </>
  );
}

/** `more` — ещё одно действие под разбором («Разобрать случай», часть 74: ещё один такой больной). */
export function OutcomeScreen({ view, next, back, more }: { view: VisitView | undefined; next: FooterAction; back: FooterAction; more?: FooterAction }) {
  const styles = useStyles();
  const theme = useTheme();
  const t = T.spikes.patient;
  const d = T.spikes.decision;
  const x = view?.decision;

  // приём закрывается (0.5.13): разбор досчитывается в следующих кадрах — пара мгновений на медленном телефоне
  if (!x && view?.finishing) return <Loading caption={d.finishing} testID="visit-finishing" />;

  if (!x) {
    return (
      <Screen footer={<Button testID={back.testID} title={back.title} onPress={back.run} />}>
        <Card>
          <P muted>{d.noDecision}</P>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen footer={<Button testID={next.testID} title={next.title} onPress={next.run} />}>
      <Card>
        {view.byDoctor ? <P testID="visit-by-doctor">{view.byDoctor}</P> : null}
        {/* вердикт — штампом цвета итога (spec 2026-10-premium-polish): верно — зелёный, почти — жёлтый, неверно — красный */}
        <Urgency big testID="visit-verdict" level={x.verdict === 'correct' ? 'green' : x.verdict === 'partly' ? 'yellow' : 'red'}
          label={!x.diagnosis ? t.noDiagnosis : x.verdict === 'correct' ? t.correct : x.verdict === 'partly' ? t.partly : t.wrong} />
        {x.diagnosis !== x.truth && db.conditions[x.diagnosis] && (
          <P testID="visit-chosen">{(view.byDoctor ? t.colleagueCase : t.selectedCase)(db.conditions[x.diagnosis].name.ru)}</P>
        )}
        <P testID="visit-truth">{t.truth(x.truthName)}</P>
        {x.diagnosis ? <P muted>{view.byDoctor ? t.doctorConfidence(x.outOf10) : t.confidence(x.outOf10)}</P> : null}
        <VisitPath result={x} />
        <Text style={styles.label}>{t.outcomeLabel}</Text>
        <P testID="visit-outcome">{x.outcome}</P>
        {x.courseNote && <P testID="visit-effect" muted>{x.courseNote}</P>}
        {x.missedCause && !view.byDoctor && <CheckPlan result={x} />}
        {view.firstTry && <P muted testID="visit-first-try">{view.firstTry}</P>}
      </Card>

      {/* что было на снимках (spec 2026-11-xray-marks, вопрос 76): в разборе контуры находок — на любом уровне */}
      {view.groups.some(g => g.image && g.marks) && (
        <CaseImagesContext.Provider value={{ mode: 'show', looked: view.looked }}>
          <Card testID="visit-images">
            <Text style={styles.label}>{t.imagesLabel}</Text>
            {view.groups.filter(g => g.image && g.marks).map(g => (
              <View key={g.key} style={styles.image}>
                <P muted>{g.name}</P>
                <ResultPicture image={g.image!} title={g.name} lines={g.lines} marks={g.marks} overlay />
              </View>
            ))}
          </Card>
        </CaseImagesContext.Provider>
      )}

      {view.achievements && view.achievements.length > 0 && (
        <Card testID="visit-achievements">
          {view.achievements.map(a => <AchievementLine key={a} text={T.profile.achievementLine(a)} />)}
        </Card>
      )}

      {view.payment && (
        <Card testID="visit-payment">
          <Text style={styles.label}>{T.sandbox.payment}</Text>
          {view.payment.map((line, i) => <P key={i} muted={i > 0}>{line}</P>)}
        </Card>
      )}

      <Card>
        <Text style={styles.label}>{t.gradesLabel}</Text>
        <View style={styles.grades}>
          {x.grades.map(g => (
            <View key={g.key} style={styles.gradeCell}>
              <Text style={[styles.gradeLetter, gradeColor(theme, g.grade)]}>{g.grade}</Text>
              <Text style={styles.gradeName}>{g.label}</Text>
            </View>
          ))}
          {/* сроки (часть 37): худшая оценка — она и входит в «Итог» */}
          {x.targets && (
            <View style={styles.gradeCell}>
              <Text testID="visit-targets-grade" style={[styles.gradeLetter, gradeColor(theme, x.targets.grade)]}>{x.targets.grade}</Text>
              <Text style={styles.gradeName}>{t.grade.targets}</Text>
            </View>
          )}
          <View style={[styles.gradeCell, styles.gradeTotal]}>
            <Text testID="visit-overall" style={[styles.gradeLetter, gradeColor(theme, x.overall)]}>{x.overall}</Text>
            <Text style={styles.gradeName}>{t.grade.overall}</Text>
          </View>
        </View>
        <Bill view={view} />
        {x.targets && (
          <>
            <Text style={styles.label}>{t.grade.targets}</Text>
            {x.targets.lines.map((line, i) => <P key={i} testID={`visit-target-line-${i}`}>{`• ${line}`}</P>)}
          </>
        )}
        {x.notes.length > 0 && (
          <>
            <Text style={styles.label}>{t.notesLabel}</Text>
            {x.notes.map((n, i) => <P key={i}>{`• ${n}`}</P>)}
          </>
        )}
        <Text style={styles.label}>{view.byDoctor ? t.doctorPlan : t.yourPlan}</Text>
        {x.plan.length === 0 ? <P muted>{t.noTreatment}</P> : x.plan.map((p, i) => <P key={i}>{`${p.name} — ${p.role}`}</P>)}
        <P muted>{`${t.settingLabel}: ${x.settingName}`}</P>
      </Card>

      <Card>
        <H>{d.reviewLabel}</H>
        {/* трудность случая (часть 92): ряд у двери и хватило ли разумному врачу расспроса и осмотра */}
        <Text style={styles.label}>{t.hardnessLabel}</Text>
        <P testID="visit-hardness">{x.hardness}</P>
        <Text style={styles.label}>{t.rationalLabel}</Text>
        <P>{x.rational}</P>
        {x.idle.length > 0 && (
          <>
            <Text style={styles.label}>{t.idleLabel}</Text>
            <P>{x.idle.join(', ')}</P>
            <P muted>{t.idleWhy}</P>
          </>
        )}
        {!db.conditions[x.diagnosis] && (
          <>
            <Text style={styles.label}>{view.byDoctor ? t.doctorTimeline : t.timelineLabel}</Text>
            {x.timeline.map((p, i) => <P key={i} muted>{`${p.label}: ${p.truth} · ${p.chosen}`}</P>)}
          </>
        )}
        <Text style={styles.label}>{t.causes}</Text>
        {x.causes.map((c, i) => <P key={i}>{`${c.finding} — ${c.cause}`}</P>)}
        <Text style={styles.label}>{t.pearls}</Text>
        {x.pearls.map((p, i) => <P key={i}>{`• ${p}`}</P>)}
        {/* разбор → энциклопедия: настоящая болезнь и, если ошиблись, та, что поставили */}
        <Button testID="visit-truth-article" kind="plain" title={T.encyclopedia.truthArticle(x.truthName)} onPress={() => openArticle(x.truth)} />
        {x.diagnosis !== x.truth && db.conditions[x.diagnosis] && (
          <Button testID="visit-chosen-article" kind="plain" title={T.encyclopedia.truthArticle(db.conditions[x.diagnosis].name.ru)} onPress={() => openArticle(x.diagnosis)} />
        )}
        {more && <Button testID={more.testID} kind="plain" title={more.title} onPress={more.run} />}
      </Card>
    </Screen>
  );
}

/** Цвет буквы оценки: A — зелёный, B — синий, C — жёлтый, D — красный. */
export function gradeColor(t: Theme, g: string) {
  return { color: g === 'A' ? t.colors.green : g === 'B' ? t.colors.info : g === 'C' ? t.colors.yellowText : t.colors.red };
}

const useStyles = makeStyles(t => ({
  point: { padding: space.m, gap: space.xs, borderRadius: t.shape.radius, backgroundColor: t.colors.bg },
  pointOn: { borderLeftWidth: 4, borderLeftColor: t.colors.accent, backgroundColor: t.colors.accentSoft },
  step: { fontSize: 15, fontWeight: '700', color: t.colors.ink },
  label: { fontSize: 13, fontWeight: '700', letterSpacing: 1.2, color: t.colors.muted, textTransform: 'uppercase', marginTop: space.s },
  grades: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  gradeCell: { width: '30%', minWidth: 90, alignItems: 'center', paddingVertical: space.s, borderRadius: t.shape.radius, backgroundColor: t.colors.bg },
  gradeTotal: { backgroundColor: t.colors.accentSoft },
  gradeLetter: { fontSize: 24, fontWeight: '800' },
  gradeName: { fontSize: 12, color: t.colors.muted, textAlign: 'center' },
  image: { gap: space.xs },
}));
