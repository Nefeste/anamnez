// Итог приёма и разбор (09-game-design.md §5): что было на самом деле, что было дальше,
// оценки по категориям, затем разбор. Главная кнопка — внизу, под большим пальцем: у
// прототипа «Следующий пациент», у смены — к очереди или к итогам дня.
import { useRef, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Text } from '../text';
import { db } from '@/content';
import { T } from '@/i18n';
import type { VisitView } from '@/state/caseView';
import { attemptOf } from '@/state/daily';
import { checkAim, costChange, nextGrade } from '@/state/replay';
import { expenses } from '@/state/expenses';
import { useSettings } from '@/state/settings';
import { article } from '@/state/encyclopedia';
import { AchievementLine, Button, Card, H, P, Screen, type ScreenScroll, Sheet, Tabs, Urgency } from '@/ui/components';
import { openArticle } from '@/ui/encyclopedia';
import { Loading } from '@/ui/Loading';
import { makeStyles, space, type Theme, touch, useTheme } from '@/ui/theme';
import type { FooterAction } from './actions';
import { DayRecap } from './DayRecap';
import { CaseImagesContext } from './caseImages';
import { ResultPicture } from './ResultPicture';
import { answerDifferences, biggestSwings, visitChanges } from './changes';
import { AnswerCheck, VisitEvidence } from './VisitEvidence';
import { breakdown, firstScore, gradeDetails, gradeSum } from './grades';

function points(x: number) {
  return String(Math.round(x * 10000) / 10000).replace('.', ',');
}

function Bill({ view, info }: { view: VisitView; info: NonNullable<ReturnType<typeof expenses>> }) {
  const styles = useStyles();
  const t = T.spikes.patient;
  const { total, reference, limits, rows } = info;
  const timeAndMoney = t.billLine(view.minutesSpent, T.common.rub(view.money));
  return (
    <>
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
    </>
  );
}

/** Четыре равных диапазона. Буква и линия различают их и без цвета. */
function ConfidenceScale({ grade }: { grade: keyof typeof T.spikes.patient.bands }) {
  const styles = useStyles();
  const names = T.spikes.patient.bands;
  return (
    <View testID="support-scale" style={styles.bands}>
      {(['D', 'C', 'B', 'A'] as const).map(letter => (
        <View key={letter} style={[styles.band, letter === grade && styles.activeBand]}>
          <Text style={[styles.bandLetter, letter === grade && styles.currentLetter]}>{letter}</Text>
          <Text style={styles.gradeName}>{names[letter]}</Text>
        </View>
      ))}
    </View>
  );
}

function ReferencePath({ example }: { example: NonNullable<VisitView['decision']> }) {
  const t = T.spikes.patient;
  const styles = useStyles();
  const path = example.referencePath;
  if (!path) return <P testID="grade-example">{example.rational}</P>;
  return (
    <>
      <H>{t.referenceTitle}</H>
      <View testID="grade-example" style={[styles.point, styles.pointOn]}>
        <Text style={styles.step}>{path.diagnosis}</Text>
        <P>{t.billLine(example.reference.minutes, T.common.rub(example.reference.money))}</P>
      </View>
      <P muted>{t.referenceNote}</P>
      {path.exams.length === 0 && <P>{t.rationalNone}</P>}
      {path.exams.map((name, i) => <P key={i} testID={`grade-exam-${i}`}>{t.referenceExam(i + 1, name)}</P>)}
    </>
  );
}

function Marks({ view, result }: { view: VisitView; result: NonNullable<VisitView['decision']> }) {
  const [selected, select] = useState<string>();
  const [example, showExample] = useState(false);
  const styles = useStyles();
  const theme = useTheme();
  const t = T.spikes.patient;
  const marks = breakdown(result);
  const sum = gradeSum(result);
  // Оставляем место для «Обоснованности» с учётом обеих настроек шрифта.
  // Если три колонки не помещаются, строки сами переходят на две или одну.
  const scale = useSettings().textScale * useWindowDimensions().fontScale;
  const cell = { flexBasis: Math.ceil(106 * Math.max(1, scale)) };
  const chosen = marks.find(m => m.key === selected);
  const bill = chosen?.key === 'thrift' && expenses(view);
  return (
    <>
      <Text style={styles.label}>{t.gradesLabel}</Text>
      {sum && <P testID="score-total">{t.scoreTotal(sum.score, sum.max, sum.cap, sum.need)}</P>}
      <P muted>{t.explainGrade}</P>
      <View style={styles.grades}>
        {marks.map(g => {
          const total = g.key === 'overall';
          const id = total ? 'visit-overall' : g.key === 'targets' ? 'visit-targets-grade' : undefined;
          return (
            <Pressable key={g.key} testID={g.key === 'thrift' ? 'visit-bill' : `grade-${g.key}`}
              accessibilityRole="button" accessibilityLabel={t.markTitle(g.label, g.grade)} onPress={() => select(g.key)}
              style={({ pressed }) => [styles.gradeCell, cell, total && styles.gradeTotal, pressed && styles.pressed]}>
              <Text testID={id} style={[styles.gradeLetter, gradeColor(theme, g.grade)]}>{g.grade}</Text>
              <Text style={[styles.gradeName, total && styles.totalName]}>{g.label}</Text>
              <Text aria-hidden style={styles.arrow}>›</Text>
            </Pressable>
          );
        })}
      </View>
      {chosen && (
        <Sheet testID={chosen.key === 'thrift' ? 'visit-bill-sheet' : 'grade-sheet'}
          visible resetKey={example ? 'example' : chosen.key}
          onClose={() => example ? showExample(false) : select(undefined)} closeTitle={example ? t.backToGrade : t.caseBack}>
          {!example && <H>{t.markTitle(chosen.label, chosen.grade)}</H>}
          {example ? <ReferencePath example={result} /> : chosen.key === 'thrift' && bill ? (
            <>
              <Bill view={view} info={bill} />
              {chosen.notes.map((note, i) => <P key={i}>{note}</P>)}
            </>
          ) : gradeDetails(result, chosen).map((note, i) => (
            i === 0 ? (
              <View key={i} style={[styles.point, styles.pointOn]}>
                <P>{note}</P>
                {chosen.key === 'defensibility' && result.diagnosis ? <ConfidenceScale grade={chosen.grade} /> : null}
              </View>
            ) : <P key={i}>{note}</P>
          ))}
          {!example && chosen.key === 'defensibility' && result.diagnosis && (
            <Button testID="grade-reference" title={t.showReference} kind="plain" onPress={() => showExample(true)} />
          )}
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

type ReviewPage = 'path' | 'case' | 'replies';
function VisitPath({ result: x, view, page, select }: {
  result: NonNullable<VisitView['decision']>; view: VisitView;
  page?: ReviewPage; select: (key?: ReviewPage) => void;
}) {
  const [expanded, expand] = useState<number>();
  const styles = useStyles();
  const t = T.spikes.patient;
  const r = T.review;
  const chosen = db.conditions[x.diagnosis]?.name.ru;
  if (!chosen || !x.timeline.length) return null;
  const swings = biggestSwings(x.timeline);
  const answers = answerDifferences(view);
  const hint = answers.length ? r.differences(answers.length)
    : swings.length ? swings.map(s => t.changedBy(s.label, s.before, s.after, s.beforeSmall, s.afterSmall)).join('\n')
      : x.timeline.length === 1 ? t.firstOnly : t.noShift;
  const steps = page === 'path' ? visitChanges(view) : [];
  const other = x.diagnosis !== x.truth;
  const pages: ReviewPage[] = ['path'];
  if (view.reviewHypothesis) pages.push('case');
  if (answers.length) pages.push('replies');
  const close = () => { select(); expand(undefined); };
  return (
    <>
      <Button testID="visit-path" kind="plain" title={t.showTurns} hint={hint} onPress={() => select('path')} />
      {page && (
        <Sheet testID="visit-path-sheet" resetKey={page} visible onClose={close} closeTitle={t.caseBack}>
          <H>{t.caseTurns}</H>
          {pages.length > 1 && (
            <Tabs<ReviewPage> testPrefix="view" items={pages.map(key => ({ key, title: r.tabs[key] }))}
              value={page} onChange={key => { expand(undefined); select(key); }} />
          )}
          {page === 'case' ? <VisitEvidence view={view} />
            : page === 'replies' ? <AnswerCheck view={view} /> : (
            <>
              <P>{(view.byDoctor ? t.colleagueCase : t.forYourChoice)(chosen)}</P>
              {other && <P>{r.trueName(x.truthName)}</P>}
              <P muted>{other ? r.different : r.same}</P>
              <P muted>{r.after}</P>
              {steps.map(p => {
                const on = expanded === p.i;
                const limit = p.summaryCount;
                const more = p.details.length - limit;
                const focus = swings.some(s => s.index === p.i);
                return (
                  <View key={p.i} testID={`path-step-${p.i}`} style={[styles.point, focus && styles.pointOn]}>
                    <Text style={styles.step}>{t.casePoint(p.i + 1, p.label)}</Text>
                    {p.after === undefined ? <P>{t.caseValue(chosen, p.chosen)}</P> : (
                      <View style={styles.percent}>
                        {other && <Text style={styles.step}>{r.yourPath}</Text>}
                        <Text style={styles.rate}>{r.share(p.before, p.after, p.beforeSmall, p.chosenSmall)}</Text>
                        {p.delta !== 0 && <Text style={styles.rateLabel}>{p.delta > 0 ? t.changeUp : t.changeDown}</Text>}
                      </View>
                    )}
                    {other && (p.truthPct === undefined ? <P muted>{t.caseValue(x.truthName, p.truth)}</P> : (
                      <View style={styles.percent}>
                        <Text style={styles.step}>{r.rightPath}</Text>
                        <Text style={styles.rate}>{r.share(p.truthBefore, p.truthPct, p.truthBeforeSmall, p.truthSmall)}</Text>
                      </View>
                    ))}
                    {p.details.slice(0, on ? undefined : limit).map((l, i) => (
                      <View key={i}>
                        <P>{l.text}</P>
                        {p.incorrect.some(e => e.f === l.f && e.shown === l.shown) && (
                          <Text style={styles.rateLabel}>{l.shown ? r.mismatch : r.missed}</Text>
                        )}
                      </View>
                    ))}
                    {p.unclear && <P muted>{p.unclear}</P>}
                    {more > 0 && (
                      <Pressable testID={`path-more-${p.i}`} accessibilityRole="button" aria-expanded={on}
                        onPress={() => expand(on ? undefined : p.i)} style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
                        <Text style={styles.rateLabel}>{on ? t.collapse : t.detailsNotShown(more)}</Text>
                      </Pressable>
                    )}
                  </View>
                );
              })}
              <P muted>{t.wholeStep}</P>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}

/** `more` — ещё одно действие под разбором («Разобрать случай», часть 74: ещё один такой больной). */
export function OutcomeScreen({ view, next, back, more, daily }: { daily?: boolean; view: VisitView | undefined; next: FooterAction; back: FooterAction; more?: FooterAction }) {
  const styles = useStyles();
  const t = T.spikes.patient;
  const d = T.spikes.decision;
  const x = view?.decision;
  const [page, select] = useState<ReviewPage>();
  const pane = useRef<ScreenScroll>(null);
  const recap = useRef<{ y: number; height: number } | undefined>(undefined);
  const theme = useTheme();
  const toRecap = () => {
    const box = recap.current;
    if (box) pane.current?.center(box.y, box.height);
  };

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

  const treatment = x.grades.find(g => g.key === 'treatment');
  const current = daily && !view.legacyDay ? attemptOf(view) : undefined;
  const step = current && nextGrade(current);
  const score = current && firstScore(x);
  const difference = current && view.previousVisit && costChange(view.previousVisit, current);
  const goal = current && view.previousVisit && view.replayAim && checkAim(view.replayAim, view.previousVisit, current);
  return (
    <Screen scrollRef={pane} footer={<Button testID={next.testID} title={next.title} onPress={next.run} />}>
      <Card>
        {view.byDoctor ? <P testID="visit-by-doctor">{view.byDoctor}</P> : null}
        {/* вердикт — штампом цвета итога (spec 2026-10-premium-polish): верно — зелёный, почти — жёлтый, неверно — красный */}
        <Urgency big testID="visit-verdict" level={x.verdict === 'correct' ? 'green' : x.verdict === 'partly' ? 'yellow' : 'red'}
          label={!x.diagnosis ? t.noDiagnosis : x.verdict === 'correct' ? t.correct : x.verdict === 'partly' ? t.partly : t.wrong} />
        {daily && treatment && (
          <View style={[styles.point, styles.pointOn]}>
            <View style={styles.standing}>
              <Text testID="summary-overall" style={styles.totalName}>
                {t.grade.overall}{' '}<Text style={[styles.letter, gradeColor(theme, x.overall)]}>{x.overall}</Text>
              </Text>
              <Text testID="summary-treatment" style={styles.totalName}>
                {t.grade.treatment}{' '}<Text style={[styles.letter, gradeColor(theme, treatment.grade)]}>{treatment.grade}</Text>
              </Text>
            </View>
            {score && (
              <View testID="summary-points">
                <Text style={styles.totalName}>{score.total}</Text>
                <Text style={styles.target}>{score.support}</Text>
              </View>
            )}
            {current && step && (
              <Text style={styles.target} testID="summary-support">
                {T.daily.gradeLine(current.support, current.confidence, !!current.underOne, step.grade, step.minimum)}
              </Text>
            )}
            {!!difference && <Text style={styles.target} testID="summary-change">{difference}</Text>}
            <View testID="summary-credit">
              {view.firstTry ? <P testID="visit-first-try">{view.firstTry}</P> : <P>{T.daily.credit(x.overall)}</P>}
            </View>
            <Pressable testID="day-options" accessibilityRole="button" onPress={toRecap}
              style={({ pressed }) => [styles.jump, pressed && styles.pressed]}>
              <Text style={styles.rateLabel}>{goal === 'evidence' ? T.daily.missedJump : view.previousVisit ? T.daily.compareJump : T.daily.goalJump}</Text>
            </Pressable>
          </View>
        )}
        {x.diagnosis !== x.truth && db.conditions[x.diagnosis] && (
          <P testID="visit-chosen">{(view.byDoctor ? t.colleagueCase : t.selectedCase)(db.conditions[x.diagnosis].name.ru)}</P>
        )}
        <P testID="visit-truth">{t.truth(x.truthName)}</P>
        {score?.trail && step && !view.byDoctor ? (
          <View testID="summary-trail" style={styles.point}>
            <Text style={styles.step}>{score.trail}</Text>
            <Text style={styles.target}>{T.daily.gradeReason}</Text>
          </View>
        ) : x.diagnosis ? <P muted>{view.byDoctor ? t.doctorConfidence(x.outOf10) : t.confidence(Math.floor(x.confidence * 100), x.confidence > 0 && x.confidence < 0.01)}</P> : null}
        <VisitPath result={x} view={view} page={page} select={select} />
        <Text style={styles.label}>{t.outcomeLabel}</Text>
        <P testID="visit-outcome">{x.outcome}</P>
        {x.courseNote && <P testID="visit-effect" muted>{x.courseNote}</P>}
        {x.missedCause && !view.byDoctor && <CheckPlan result={x} />}
        {(!daily || !treatment) && view.firstTry && <P muted testID="visit-first-try">{view.firstTry}</P>}
        {daily && <P muted testID="visit-recorded">{T.daily.recorded}</P>}
      </Card>

      {daily && (
        <View onLayout={e => { recap.current = e.nativeEvent.layout; }}>
          <DayRecap view={view} explain={view.reviewHypothesis && x.timeline.length ? () => select('case') : undefined} />
        </View>
      )}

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
        <Marks view={view} result={x} />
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
        <AnswerCheck view={view} summary />
        {db.conditions[x.diagnosis] && x.timeline.length > 0 && answerDifferences(view).length > 3 && (
          <Button testID="all-replies" kind="plain" title={T.review.check} onPress={() => select('replies')} />
        )}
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
  target: { fontSize: 15, lineHeight: 21, color: t.colors.ink },
  standing: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', justifyContent: 'space-between', gap: space.s },
  letter: { fontSize: 21, fontWeight: '800' },
  jump: { minHeight: touch, justifyContent: 'center', borderTopWidth: 1, borderTopColor: t.colors.edge, marginTop: space.xs },
  point: { padding: space.m, gap: space.xs, borderRadius: t.shape.radius, backgroundColor: t.colors.bg },
  pointOn: { borderLeftWidth: 4, borderLeftColor: t.colors.accent, backgroundColor: t.colors.accentSoft },
  percent: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.s },
  rate: { fontFamily: t.fonts.mono, color: t.colors.ink, fontSize: 16 },
  rateLabel: { fontWeight: '700', fontSize: 14, color: t.colors.accent },
  more: { minHeight: touch, justifyContent: 'center' },
  step: { fontSize: 15, fontWeight: '700', color: t.colors.ink },
  label: { fontSize: 13, fontWeight: '700', letterSpacing: 1.2, color: t.colors.muted, textTransform: 'uppercase', marginTop: space.s },
  grades: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  gradeCell: {
    flexGrow: 1, flexShrink: 1, minWidth: '30%', maxWidth: '100%', minHeight: 56, alignItems: 'center', justifyContent: 'center',
    paddingVertical: space.s, borderRadius: t.shape.radius, backgroundColor: t.colors.bg,
  },
  pressed: { opacity: 0.65 },
  arrow: { position: 'absolute', right: space.s, top: space.xs, color: t.colors.accent, fontSize: 20, fontWeight: '700' },
  gradeTotal: { flexDirection: 'row-reverse', gap: space.m, backgroundColor: t.colors.accentSoft },
  totalName: { fontSize: 16, fontWeight: '700', color: t.colors.ink },
  bands: { flexDirection: 'row', gap: space.xs, marginTop: space.s },
  band: { flex: 1, alignItems: 'center', paddingTop: space.xs, borderTopWidth: 2, borderColor: t.colors.edge },
  activeBand: { borderTopWidth: 4, paddingTop: space.xs - 2, borderColor: t.colors.accent },
  bandLetter: { fontSize: 18, lineHeight: 22, color: t.colors.muted },
  currentLetter: { fontWeight: '800', color: t.colors.accent },
  gradeLetter: { fontSize: 24, fontWeight: '800' },
  gradeName: { fontSize: 12, color: t.colors.muted, textAlign: 'center' },
  image: { gap: space.xs },
}));
