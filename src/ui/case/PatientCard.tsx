// Карта пациента (09-game-design.md §5, spec 2026-10-patient-card): сверху закреплены шапка пациента и «Похоже на»,
// внизу — вкладки «Карта · Спросить · Осмотреть · Назначить» и «Решение»; у каждой вкладки своя прокрутка (0.6.0,
// решение владельца по вопросу 43). «Карта» — из двух частей с переключателем сверху: «Результаты» — журнал, «Гипотезы»
// — «Похоже на», «Ваш ряд» и правила; у каждой части своя прокрутка (0.6.5, вопрос 46). Решение — отдельный экран.
// Общая для прототипа П4, смены, «Случая дня» и «Разобрать случай»: вид и действия приходят снаружи.
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { type LayoutChangeEvent, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { buzz, play } from '@/audio/sounds';
import { T } from '@/i18n';
import type { StaffPortrait } from '@/render/look';
import { Portrait } from '@/render/Portrait';
import { examInfo, examsByAction, type Line, type ResultGroup, type TermInfo, type VisitView } from '@/state/caseView';
import { useSettings } from '@/state/settings';
import { Button, Card, Chip, H, P, Pane, Screen, type ScreenScroll, Sheet, Tabs } from '@/ui/components';
import { examIcon } from '@/ui/itemIcons';
import { ArrivalMark } from './ArrivalMark';
import { TermSheet } from '@/ui/TermSheet';
import { makeStyles, space, touch } from '@/ui/theme';
import { Text } from '../text';
import type { CaseActions, FooterAction } from './actions';
import { type CardTab, CardTabs } from './CardTabs';
import { Dangers, dangerLine } from './Dangers';
import { Differential } from './Differential';
import { BodyMap, PlacePanel } from './Examine';
import { FirstMeasures } from './FirstMeasures';
import { Possibilities } from './Possibilities';
import { CaseImagesContext } from './caseImages';
import { Readings } from './Readings';
import type { ExamPlace } from './places';
import { OrderPreview } from './OrderPreview';
import { longestOf, partsOf, Referral } from './Referral';
import { MeasurementLink, ReadyResult, ResultPicture } from './ResultPicture';
import { readyLinks } from './ready';
import type { SectionChoice } from './sections';
import { examSound } from './sounds';
import { useQuestionTap } from './useQuestionTap';
import { Questions, ReadReply, Talk } from './Talk';

/** Звук прибора или процедуры по обследованию (spec 2026-10-premium-polish); у расспроса и осмотра руками его нет. */
function sound(exam: string) {
  const s = examSound(exam);
  if (s) play(s);
}

type Where = 'known' | 'list' | 'pane';
type Target = { key: string; skip?: string; batch?: string[]; mark?: View; awaitingRow?: boolean };
/** Часть «Карты» (вопрос 46): журнал результатов или доска гипотез. */
type CardPart = 'results' | 'board';

/** Сколько после действия держать ответ посередине: пока раскладка выше не улеглась; листаете сами — сразу перестаём. */
const CENTER_MS = 900;
const WAIT_MS = 8000;
/** Ключ первого нового — к нему после «Подождать»: в «Известно» на «Карте», в списке — на остальных вкладках. */
const FIRST_FRESH = 'fresh';
const HYPOTHESES = 'hypotheses';

/**
 * С чего начать приём: игрок уже что-то сделал (вернулся с результатами), приём закончен или его ведёт нанятый врач —
 * с «Карты»; новый пациент — со «Спросить», а давление, что померила медсестра, ждёт на «Карте» числом нового.
 */
const firstTab = (v: VisitView, readOnly: boolean): CardTab =>
  // «Нелюдимый врач» (часть 91): расспроса нет — с «Осмотреть»
  (v.acted || v.decision || readOnly ? 'card' : v.challenges?.includes('mute') ? 'examine' : 'ask');

/**
 * Последнее у пациента — вкладка, место на фигуре, отмеченное в бланке — и после того, как экран карты собрали заново:
 * из справки «Подробнее» в веб-сборке назад — там же. Немного: только что принятые.
 */
function recent<V>() {
  const seen = new Map<number, V>();
  return {
    get: (patient: number) => seen.get(patient),
    set: (patient: number, value: V | undefined) => {
      seen.delete(patient);
      if (value !== undefined) seen.set(patient, value);
      if (seen.size > 20) seen.delete(seen.keys().next().value!);
    },
  };
}
const lastTab = recent<CardTab>();
const lastPlace = recent<ExamPlace>();
const lastMarked = recent<string[]>();
const lastPart = recent<CardPart>();
/** закрытые полосы над картой (часть 105): «Похоже на» и опасные причины — у этого пациента */
type Strip = 'likely' | 'danger';
const lastClosed = recent<Strip[]>();
/** Новый заход к тому же пациенту не наследует неотправленные галочки и закрытые подсказки. */
export function clearVisitControls(key: number) {
  for (const cache of [lastTab, lastPlace, lastMarked, lastPart, lastClosed]) cache.set(key, undefined);
}

const startTab = (v: VisitView, readOnly: boolean): CardTab => lastTab.get(v.portrait.key) ?? firstTab(v, readOnly);

/**
 * `readOnly` — приём ведёт нанятый врач (spec 2026-09-hired-doctors, часть 19): видно, что он
 * узнал, но действий и решения нет; внизу — своя кнопка («Забрать себе»); рядом с его строкой — его портрет (0.5.7).
 */
export function PatientCard({ view: v, actions, readOnly }: { view: VisitView; actions: CaseActions; readOnly?: { note: string; portrait?: StaffPortrait; footer: FooterAction & { hint?: string } } }) {
  const styles = useStyles();
  const key = v.portrait.key;
  const { rootRef, picked: fromPicker, capture } = useQuestionTap();
  // вкладка привязана к пациенту; приём закончен или его ведёт нанятый врач — только «Карта»
  const [picked, setPicked] = useState<{ patient: number; tab: CardTab }>(() => ({ patient: key, tab: startTab(v, !!readOnly) }));
  if (picked.patient !== key) setPicked({ patient: key, tab: startTab(v, !!readOnly) });
  const tabbed = !readOnly && !v.decision;
  const tab: CardTab = !tabbed ? 'card' : picked.patient === key ? picked.tab : startTab(v, !!readOnly);
  // часть «Карты» — у этого пациента; приём закончен или его ведёт нанятый врач — только результаты
  const [partPicked, setPartPicked] = useState<{ patient: number; part: CardPart }>(() => ({ patient: key, part: lastPart.get(key) ?? 'results' }));
  const part: CardPart = !tabbed ? 'results' : partPicked.patient === key ? partPicked.part : lastPart.get(key) ?? 'results';
  // свой лист — у каждой вкладки и у каждой части «Карты»
  const pane = tab === 'card' ? `card:${part}` : tab;
  const [term, setTerm] = useState<TermInfo | null>(null);
  // что раскрыл игрок — у этого пациента; новый пациент начинается свёрнутым
  const [opened, setOpened] = useState<{ patient: number; keys: string[] }>({ patient: key, keys: [] });
  const [selected, setSelected] = useState<{ patient: number; exam: string; ids: string[]; focus?: string }>();
  // Вкладку можно сменить, не потеряв ручное сворачивание свежего результата.
  const [folds, setFolds] = useState<{ patient: number; sections: Partial<Record<string, SectionChoice>> }>();
  const sections = folds?.patient === key ? folds.sections : {};
  const openKeys = opened.patient === key ? opened.keys : [];
  const isOpen = (k: string) => openKeys.includes(k);
  const toggle = (k: string) => setOpened({ patient: key, keys: isOpen(k) ? openKeys.filter(x => x !== k) : [...openKeys, k] });
  // место на фигуре, чьи осмотры открыты, — у этого пациента; касание открытого закрывает
  const [where, setWhere] = useState<{ patient: number; place?: ExamPlace }>(() => ({ patient: key, place: lastPlace.get(key) }));
  const place = where.patient === key ? where.place : lastPlace.get(key);
  const pickPlace = (next: ExamPlace) => {
    const open = place === next ? undefined : next;
    lastPlace.set(key, open);
    setWhere({ patient: key, place: open });
  };
  // полосы над картой закрываются (часть 105, просьба владельца 01.11.2026): подсказки — у этого пациента, «За это время»
  // — до следующего события; выключены в настройках — подсказок полосой нет ни у кого
  const hintStrips = useSettings().hintStrips;
  const [closed, setClosed] = useState<{ patient: number; strips: Strip[] }>(() => ({ patient: key, strips: lastClosed.get(key) ?? [] }));
  const closedNow = closed.patient === key ? closed.strips : lastClosed.get(key) ?? [];
  const closeStrip = (x: Strip) => {
    lastClosed.set(key, [...closedNow, x]);
    setClosed({ patient: key, strips: [...closedNow, x] });
  };
  const shown = (x: Strip) => hintStrips && !closedNow.includes(x);
  const [heard, setHeard] = useState<readonly string[]>();
  const [openedResult, setOpenedResult] = useState<{ patient: number; row: string }>();
  const openedGroup = openedResult?.patient === key ? v.groups.find(g => g.key === openedResult.row) : undefined;
  const ready = readyLinks(v);
  // отмеченное в бланке направления, по порядку отметки, — у этого пациента; сделанное и недоступное — не в счёт
  const [marks, setMarks] = useState<{ patient: number; ids: string[] }>(() => ({ patient: key, ids: lastMarked.get(key) ?? [] }));
  const marked = (marks.patient === key ? marks.ids : lastMarked.get(key) ?? []).filter(id => !v.done.includes(id) && !v.unavailable[id]);
  const setMarked = (ids: string[]) => {
    lastMarked.set(key, ids.length > 0 ? ids : undefined);
    setMarks({ patient: key, ids });
  };
  // подсказка «нажмите, чтобы узнать» — пока игрок ни разу не открыл справку
  const [hinted, setHinted] = useState(false);
  const t = T.spikes.patient;
  const d = T.spikes.decision;
  const groups = examsByAction(v.portrait);
  // «Известно»: новое, то, где что-то нашли, и снимки — на виду; где ничего не нашли — одной строкой
  const loud = v.groups.filter(g => g.fresh || g.unclear || found(g) || g.image);
  const quiet = v.groups.filter(g => !loud.includes(g));
  const firstFresh = loud.find(x => x.fresh);

  useEffect(() => {
    if (v.meanwhile.length > 0) {
      const kind = v.alarm ? 'alarm' : v.urgent ? 'urgent' : 'ready';
      play(kind);
      buzz(kind);
    }
  }, [v.meanwhile, v.urgent, v.alarm]);

  // ответ на сделанное — посередине листа (отзыв владельца 16.10.2026, 0.5.20): что выше, растёт вместе с ответом, а
  // прокрутка на Android места не держит. Где что лежит — по onLayout: строка — от начала своей карточки, карточка — от
  // начала листа; ставим, когда раскладка улеглась. У каждой вкладки свой лист, и места — свои
  const scroll = useRef<ScreenScroll>(null);
  const cardY = useRef<Record<Where, number>>({ known: 0, list: 0, pane: 0 });
  const rows = useRef(new Map<string, { card: Where; y: number; height: number; id?: string }>());
  // `skip` — новое, что было до «Подождать»: ставим следующее, а не его
  const want = useRef<Target | null>(null);
  const form = useRef<View>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const expiry = useRef<ReturnType<typeof setTimeout> | null>(null);
  // где был лист каждой вкладки — у этого пациента: вернулись на вкладку — там же
  const offsets = useRef<{ patient: number; y: Record<string, number> }>({ patient: key, y: {} });
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    if (expiry.current) clearTimeout(expiry.current);
  }, []);
  const centerSoon = () => {
    if (!want.current || want.current.awaitingRow) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      const w = want.current;
      if (!w) return;
      if (w.mark) {
        // Раздел выше раскрылся, но размеры самой строки не изменились.
        // В браузере у неё могло не быть нового onLayout. Измеряем после
        // появления панели в одной системе координат с бланком.
        const sheet = form.current?.getBoundingClientRect();
        const row = w.mark.getBoundingClientRect();
        if (sheet && row.height > 0) scroll.current?.center(cardY.current.list + row.top - sheet.top, row.height, true);
        return;
      }
      if (w.batch) {
        // Фильтр или закрытый раздел могут оставить в бланке только часть штампов.
        const positions = w.batch.flatMap(k => {
          const row = rows.current.get(k);
          return row ? [{ y: cardY.current.list + row.y, height: row.height }] : [];
        });
        scroll.current?.showRows?.(positions);
        return;
      }
      const r = rows.current.get(w.key);
      if (r && !(w.skip && r.id === w.skip)) scroll.current?.center(cardY.current[r.card] + r.y, r.height, w.key === FIRST_FRESH || w.key === HYPOTHESES || (r.card === 'list' && tab === 'order'));
    }, 40);
  };
  const follow = (target: Target, ms = CENTER_MS) => {
    if (timer.current) clearTimeout(timer.current);
    if (expiry.current) clearTimeout(expiry.current);
    want.current = target;
    // Время на уточнение прокрутки считаем от первого измерения нужной строки.
    // Новое действие, смена листа или жест сбрасывают и ещё не измеренную цель.
    if (target.awaitingRow) return;
    expiry.current = setTimeout(() => {
      want.current = null;
    }, ms);
    centerSoon();
  };
  const placeCard = (card: Where, e: LayoutChangeEvent) => {
    cardY.current[card] = e.nativeEvent.layout.y;
    centerSoon();
  };
  const placeRow = (k: string, card: Where, { y, height }: { y: number; height: number }, id?: string) => {
    rows.current.set(k, { card, y, height, id });
    const target = want.current;
    if (target?.awaitingRow && target.key === k) follow({ key: k });
    else if (target?.key === k || target?.batch?.includes(k)) centerSoon();
  };
  const remember = (y: number, atEnd: boolean) => {
    if (offsets.current.patient !== key) offsets.current = { patient: key, y: {} };
    offsets.current.y[pane] = tab === 'ask' && atEnd ? Infinity : y;
  };
  const setTab = (next: CardTab) => {
    want.current = null;
    rows.current.clear();
    lastTab.set(key, next);
    setPicked({ patient: key, tab: next });
  };
  const setPart = (next: CardPart) => {
    want.current = null;
    rows.current.clear();
    lastPart.set(key, next);
    setPartPicked({ patient: key, part: next });
  };

  // «Практикант» (spec 2026-10-trainee): сверху то, что относится к жалобе, и сделанное; остальное — свёрнуто
  const focus = v.focus ? new Set(v.focus) : undefined;
  const askMain = focus ? groups.ask.filter(id => focus.has(id) || v.done.includes(id)) : groups.ask;
  const askRest = focus ? groups.ask.filter(id => !askMain.includes(id)) : [];
  // До первого ответа подсказка и вопросы живут в одной прокрутке. Пустая
  // лента со scrollToEnd обрезала текст цели на небольшом экране.
  const opening = tab === 'ask' && !v.challenges?.includes('mute')
    && !v.groups.some(g => !g.card && groups.ask.includes(g.exam));
  // первое новое на листе вкладки — к нему после «Подождать»; в бланке — по порядку разделов
  const rowsOfTab = tab === 'order' ? partsOf(groups.order, focus).flatMap(x => x.ids) : tab === 'ask' ? groups.ask : [];
  const freshRow = rowsOfTab.find(id => v.done.includes(id) && v.groups.some(g => g.exam === id && g.fresh));

  const freshKey = v.groups.find(g => g.fresh && g.exam === freshRow)?.key;
  // касание — вибрацией: звук касания на телефоне не понравился (отзыв на 0.0.2)
  const doExam = (id: string) => {
    buzz('tap');
    sound(id);
    follow({ key: `done:${id}`, awaitingRow: true });
    actions.act(id);
  };
  // бланк: галочка — отметить или снять; «Отправить» — отмеченное разом, по порядку отметки; к первому — ответ
  const mark = (id: string, row?: View | null) => {
    if (marked.includes(id)) {
      want.current = null;
      setMarked(marked.filter(x => x !== id));
    } else {
      // Панель меняет высоту листа. Уже видимую строку оставляем на месте.
      if (row) follow({ key: `mark:${id}`, mark: row });
      else want.current = null;
      setMarked([...marked, id]);
    }
  };
  // «Скупой главврач» (часть 91): сколько стоит отмеченное и не больше ли оставшегося на пациента
  const markedCost = marked.reduce((a, id) => a + examInfo(id).cost, 0);
  const over = v.budget !== undefined && markedCost > v.budget.left;
  const send = () => {
    if (marked.length === 0 || over) return;
    buzz('tap');
    sound(marked[0]);
    const batch = marked.map(id => `done:${id}`);
    if (batch.length > 1) for (const k of batch) rows.current.delete(k);
    follow({ key: batch[0], batch: batch.length > 1 ? batch : undefined });
    setMarked([]);
    if (actions.actAll) actions.actAll(marked);
    else for (const id of marked) actions.act(id);
  };
  // пришли результаты — к первому новому; часы доживают ожидание в следующих кадрах, поэтому дольше
  const wait = () => {
    // новое придёт в журнал: с доски гипотез — к нему
    if (tab === 'card' && part === 'board') setPart('results');
    // На прошлом шаге в этом месте могла быть ЭКГ. Нельзя начинать прокрутку
    // к старой строке, пока новый результат ещё не получил свой onLayout.
    rows.current.delete(FIRST_FRESH);
    follow({ key: FIRST_FRESH, skip: tab === 'card' ? firstFresh?.key : freshKey }, WAIT_MS);
    actions.waitForResults();
  };
  const explain = (info: TermInfo) => {
    setHinted(true);
    setTerm(info);
  };
  // отпустили ждать или попросили подождать — вернётся с новым: тогда с «Карты», а не с прежней вкладки
  const sendAway = actions.sendAway ? () => {
    lastTab.set(key, undefined);
    lastPlace.set(key, undefined);
    lastMarked.set(key, undefined);
    lastPart.set(key, undefined);
    actions.sendAway?.();
  } : undefined;

  // внизу, под большим пальцем: нанятый врач — «Забрать себе»; приём закончен — итог и разбор; иначе — вкладки и «Решение»
  const bottom = readOnly
    ? <View style={styles.footer}><Button testID={readOnly.footer.testID} title={readOnly.footer.title} hint={readOnly.footer.hint} onPress={readOnly.footer.run} /></View>
    : v.decision
      ? <View style={styles.footer}><Button testID="visit-to-outcome" title={d.toOutcome} onPress={() => router.push(actions.routes.outcome)} /></View>
      : <CardTabs value={tab} onChange={setTab} fresh={v.freshCount}
          decide={{ title: d.open, hint: v.draft.diagnosis ? d.diagnosis(v.draftDiagnosisName ?? '') : undefined, onPress: () => router.push(actions.routes.decision) }} />;

  // ждём результатов или пациента из другого кабинета — полосой над вкладками, видно с любой из них
  const [showTimes, setShowTimes] = useState(false);
  const waiting = (v.pending.length > 0 || !!v.away) && !v.decision && !readOnly;
  // ждать нечего, а ждёт кто-то срочнее (часть 37): привезли с болью в груди — к нему
  const stepOut = !waiting && !!v.canStepOut && !!sendAway && !readOnly && !v.decision;

  // разметка снимков (spec 2026-11-xray-marks): чужой приём — только смотреть, задачи нет
  const images = { mode: v.marks, looked: v.looked, ...(actions.look && !readOnly ? { look: actions.look } : {}) };

  return (
    <CaseImagesContext.Provider value={images}>
    <Screen scroll={false}>
      <View ref={rootRef} onStartShouldSetResponderCapture={capture} style={styles.page}>
        <Head v={v} readOnly={readOnly} open={isOpen('complaints')} onToggle={() => toggle('complaints')} />
        {/* «Похоже на» — полосой под шапкой: видно с любой вкладки; в ряд — на «Карте» */}
        {v.hints.length > 0 && !v.decision && !readOnly && shown('likely') ? (
          <View testID="likely-strip" style={styles.likely}>
            <Possibilities key={key} v={v} ask={id => { setTab('ask'); doExam(id); }}
              remember={(exam, ids, focus) => setSelected({ patient: key, exam, ids, focus })}
              board={() => { setTab('card'); setPart('board'); }} />
            <CloseStrip testID="likely-close" label={t.closeStrip(t.likelyShort)} onPress={() => closeStrip('likely')} />
          </View>
        ) : null}
        {/* подсказка «Практиканту» (часть 94): опасные причины жалобы — строкой; касание — к ним, на доску гипотез */}
        {v.danger && !v.decision && !readOnly && shown('danger') ? (
          <View style={styles.likely}>
            <Pressable testID="danger-strip" accessibilityRole="button" accessibilityHint={t.dangerShow} onPress={() => {
              setTab('card');
              setPart('board');
            }} style={({ pressed }) => [styles.stripMain, pressed && styles.pressed]}>
              <Text numberOfLines={2} style={styles.likelyText}>{dangerLine(v.danger)}</Text>
            </Pressable>
            <CloseStrip testID="danger-close" label={t.closeStrip(t.stripDanger)} onPress={() => closeStrip('danger')} />
          </View>
        ) : null}
        {/* за это время (смена): пришёл срочный, у больного в смотровой остановилось сердце — сразу, с любой вкладки */}
        {v.meanwhile.length > 0 && v.meanwhile !== heard ? (
          <View style={styles.meanwhile}>
            <ScrollView style={styles.messages} contentContainerStyle={styles.messageList} nestedScrollEnabled>
              {v.meanwhile.map((m, i) => {
                const group = ready[i];
                const label = group?.image?.kind === 'ecg' ? T.choices.ecgReport : m;
                return group ? (
                  <Pressable key={group.key} testID={`ready-${group.exam}`}
                    accessibilityRole="button" accessibilityLabel={label} accessibilityHint={T.choices.reportHint}
                    style={({ pressed }) => [styles.openReport, pressed && styles.pressed]}
                    onPress={() => setOpenedResult({ patient: key, row: group.key })}>
                    <Text testID={`meanwhile-${i}`} style={[styles.stripLine, styles.subject]}>{label}</Text>
                    <Text style={styles.openLabel}>{T.choices.reportOpen}</Text>
                  </Pressable>
                ) : (
                  <Text key={i} testID={`meanwhile-${i}`} style={styles.stripLine}>
                    {i === 0 ? <Text style={styles.meanwhileLabel}>{`${t.meanwhile}: `}</Text> : null}
                    {m}
                  </Text>
                );
              })}
            </ScrollView>
            <CloseStrip testID="meanwhile-close" label={t.closeStrip(t.meanwhile)} onPress={() => setHeard(v.meanwhile)} />
          </View>
        ) : null}

        {/* «Карта»: переключатель частей — над листом, не уезжает с прокруткой */}
        {tab === 'card' && tabbed ? (
          <View style={styles.parts}>
            <Tabs<CardPart> testPrefix="part" value={part} onChange={setPart} items={[
              { key: 'results', title: v.freshCount > 0 ? t.partResultsFresh(v.freshCount) : t.partResults },
              { key: 'board', title: t.partBoard },
            ]} />
          </View>
        ) : null}

        {!opening && <Pane key={`${key}:${pane}`} startAt={() => (offsets.current.patient === key ? offsets.current.y[pane] : undefined) ?? (tab === 'ask' ? Infinity : 0)}
          onScrollY={remember} scrollRef={scroll} onDrag={() => { want.current = null; }} testID={`pane-${tab}`}>
          {tab === 'card' && part === 'results' ? (
            <>
              {v.returnNote ? <P testID="visit-return">{v.returnNote}</P> : null}
              {v.payerNote ? <P muted testID="visit-payer">{v.payerNote}</P> : null}
              {/* привезённый скорой в смотровой (spec 2026-10-first-measures, часть 95): монитор и первые меры — на «Карте»,
                  а не в шапке, чтобы шапка не отнимала места у вкладок; хуже — строкой «За это время» с любой вкладки */}
              {v.measures ? (
                <Card>
                  <FirstMeasures v={v.measures} onGive={readOnly ? undefined : actions.measure} testID="visit-measures" compact />
                </Card>
              ) : null}
              {/* сделанные сроки — здесь, идущие — в шапке; номер строки — тот же, что в шапке */}
              {v.targets?.some(x => x.done) ? (
                <Card>
                  <Text style={styles.label}>{t.targetsDone}</Text>
                  {v.targets.map((x, i) => (x.done ? <P key={i} testID={`visit-target-${i}`}>{x.text}</P> : null))}
                </Card>
              ) : null}
              {v.decision ? (
                <Card>
                  <H>{d.finished}</H>
                  <P testID="visit-finished">{v.decision.outcome}</P>
                </Card>
              ) : null}
              <Card onLayout={e => placeCard('known', e)}>
                <View style={styles.knownHead}>
                  <Text style={styles.label}>{t.known}</Text>
                  {v.freshCount > 0 && <Text testID="visit-fresh-count" style={styles.freshCount}>{t.freshCount(v.freshCount)}</Text>}
                </View>
                {v.groups.length === 0 ? <P muted>{t.none}</P> : (
                  <>
                    {/* новые результаты — сверху, выделены и целиком; прежние — что нашли, остальное свёрнуто */}
                    {loud.map(g => (
                      <KnownGroup key={g.key} g={g} open={g.fresh || isOpen(g.key)} onToggle={() => toggle(g.key)} explain={explain}
                        onLayout={g === firstFresh ? e => placeRow(FIRST_FRESH, 'known', e.nativeEvent.layout, g.key) : undefined} />
                    ))}
                    {quiet.length > 0 && (
                      <Pressable testID="visit-quiet" accessibilityRole="button" aria-expanded={isOpen('quiet')} onPress={() => toggle('quiet')}
                        style={({ pressed }) => [styles.quiet, pressed && styles.pressed]}>
                        <Text style={styles.quietText}>{t.quiet(quiet.map(g => g.name).join(', '))}</Text>
                        <Text style={styles.chevron}>{isOpen('quiet') ? '▴' : '▾'}</Text>
                      </Pressable>
                    )}
                    {isOpen('quiet') && quiet.map(g => <KnownGroup key={g.key} g={g} open explain={explain} />)}
                  </>
                )}
                {!hinted && <P muted>{t.tapForHint}</P>}
              </Card>
            </>
          ) : tab === 'card' ? (
            // доска гипотез: «Похоже на» — в ряд, опасные причины «Практиканту» (часть 94), «Ваш ряд», правила решения
            <>
              {tabbed && v.hints.length > 0 && (
                <Card>
                  <Text style={styles.label}>{t.likely}</Text>
                  {/* из подсказки — в дифференциальный ряд (spec 2026-10-differential) */}
                  {v.hints.map(h => {
                    const inRow = v.differential.some(x => x.id === h.id);
                    return (
                      <View key={h.id} style={styles.hint}>
                        <View style={styles.headText}>
                          <P testID={`likely-${h.id}`}>{`${h.name} — ${h.word ?? (h.estimate ? T.daily.percent(h.estimate) : t.similar(h.outOf10))}`}</P>
                        </View>
                        <Chip testID={`likely-add-${h.id}`} strong={inRow} text={inRow ? T.spikes.differential.inRow : T.spikes.differential.toRow} onPress={() => actions.toggleHypothesis(h.id)} />
                      </View>
                    );
                  })}
                </Card>
              )}
              {tabbed && <Dangers v={v} actions={actions} explain={explain} />}
              {tabbed && <Differential v={v} actions={actions} onLayout={e => placeRow(HYPOTHESES, 'pane', e.nativeEvent.layout)} />}
              {/* правила решения (часть 32): оттавские — нужен ли снимок по уже проверенному */}
              {tabbed && v.rules.length > 0 && (
                <Card>
                  <Text style={styles.label}>{t.rules}</Text>
                  {v.rules.map(r => <P key={r.id} testID={`rule-${r.id}`}>{`${r.name}. ${r.text}`}</P>)}
                </Card>
              )}
            </>
          ) : tab === 'ask' ? (
            // беседа: заданные вопросы и реплики пациента по порядку; вопросы — внизу, под листом
            <View onLayout={e => placeCard('list', e)}>
              {/* «Нелюдимый врач» (часть 91): расспроса нет — что известно и откуда */}
              {v.challenges?.includes('mute') ? <P muted testID="challenge-ask-note">{T.challenges.askNote}</P> : null}
              <Talk key={key} v={v} asks={new Set(groups.ask)} selected={selected?.patient === key ? selected : undefined}
                board={tabbed ? () => {
                  // Переход к проверке версии ведёт к своему ряду, даже если
                  // над ним большой список подсказок. Сам он ряд не меняет.
                  setTab('card');
                  setPart('board');
                  follow({ key: HYPOTHESES, awaitingRow: true });
                } : undefined}
                onRow={(id, box) => {
                  placeRow(`done:${id}`, 'list', box);
                  if (id === freshRow) placeRow(FIRST_FRESH, 'list', box, freshKey);
                }} />
            </View>
          ) : tab === 'examine' ? (
            <BodyMap v={v} ids={groups.examine} place={place} onPlace={pickPlace} focus={focus} />
          ) : (
            // бланк направления: строки — прямо в столбце, где легла каждая — от его начала
            <View ref={form} collapsable={false} onLayout={e => placeCard('list', e)} style={styles.form}>
              {/* «Земский врач» (часть 91): анализов и снимков нет */}
              {v.challenges?.includes('rural') ? <P muted testID="challenge-order-note">{T.challenges.orderNote}</P> : null}
              <Referral v={v} ids={groups.order} focus={focus} marked={marked} onMark={mark} isOpen={isOpen} toggle={toggle} explain={explain}
                sections={sections} onSection={(name, choice) => setFolds({ patient: key, sections: { ...sections, [name]: choice } })}
                onRow={(id, e) => {
                  placeRow(`done:${id}`, 'list', e.nativeEvent.layout);
                  if (id === freshRow) placeRow(FIRST_FRESH, 'list', e.nativeEvent.layout, freshKey);
                }} />
            </View>
          )}
        </Pane>}

        {tab === 'ask' ? (
          <Questions v={v} opening={opening} ids={askMain} rest={askRest} restOpen={isOpen('rest:ask')} onRest={() => toggle('rest:ask')}
            onAsk={(id, event) => { if (event) fromPicker(event); doExam(id); }} explain={explain} />
        ) : null}
        {tab === 'examine' && place ? (
          <PlacePanel v={v} place={place} ids={groups.examine} focus={focus} isOpen={isOpen} toggle={toggle}
            onExam={id => {
              buzz('tap');
              sound(id);
              actions.act(id);
            }}
            explain={explain} onClose={() => pickPlace(place)} />
        ) : null}
        {tab === 'order' && marked.length > 0 ? (
          // При записи через диспетчера смены точный срок зависит от очереди. «Скупой главврач»
          // (часть 91): отмечено дороже, чем осталось на пациента, — отправить нельзя, сказано, сколько осталось
          <View testID="order-bar" onLayout={centerSoon} style={[styles.strip, styles.orderBar]}>
            <View style={styles.stripText}>
              {actions.actAll ? (
                <>
                  <Text testID="order-sum" style={styles.stripLine}>{T.choices.marked(marked.length, T.common.rub(markedCost))}</Text>
                  <Text style={styles.stripLine}>{T.choices.duringShift(longestOf(v, marked))}</Text>
                </>
              ) : (
                <OrderPreview key={key} start={v.clockMinutes} ids={marked} cost={markedCost} save={setMarked} />
              )}
              {over ? <Text testID="order-over" style={[styles.stripLine, styles.stripUrgent]}>{T.challenges.overBudget(T.common.rub(v.budget!.left))}</Text> : null}
            </View>
            <Pressable testID="order-send" accessibilityRole="button" accessibilityHint={T.spikes.referral.sendHint} onPress={send} disabled={over}
              style={({ pressed }) => [styles.stripButton, styles.sendButton, over && styles.sendOff, pressed && styles.pressed]}>
              <Text style={[styles.stripButtonText, styles.sendText]}>{T.spikes.referral.send}</Text>
            </Pressable>
          </View>
        ) : null}
        {waiting ? (
          // две кнопки — под строками: иначе строки зажаты в узкий столбец
          <View style={[styles.strip, v.canSendAway && !!sendAway && styles.stripTall]}>
            <View style={styles.stripText}>
              {/* ждёт кто-то срочнее (замечание владельца 24.10.2026) — отпустить и принять его, а не ждать */}
              {v.urgentWaiting ? <Text testID="visit-urgent" style={[styles.stripLine, styles.stripUrgent]}>{t.urgentWaiting}</Text> : null}
              {v.away ? <Text testID="visit-away" style={styles.stripLine}>{v.away}</Text> : null}
              {v.pending.length > 0 ? (
                <Pressable testID="visit-pending" accessibilityRole="button" accessibilityLabel={t.waiting(v.pending.map(p => t.pendingShort(p.name, p.at)).join('; '))}
                  accessibilityHint={t.pendingHelp} onPress={() => setShowTimes(true)}
                  style={({ pressed }) => [styles.pending, pressed && styles.pressed]}>
                  {v.pending.length === 1 ? (
                    <>
                      <Text style={styles.pendingHead}>{T.choices.pendingOne(v.pending[0].at)}</Text>
                      <Text testID="pending-name" style={styles.stripLine}>{v.pending[0].name}</Text>
                    </>
                  ) : (
                    <>
                      <Text style={styles.pendingHead}>{t.pendingHead(v.pending.length)}</Text>
                      <Text style={styles.stripLine}>{t.pendingTimes(v.pending)}</Text>
                    </>
                  )}
                </Pressable>
              ) : null}
            </View>
            <View style={styles.stripButtons}>
              {v.canSendAway && sendAway ? (
                <Pressable testID="visit-send-away" accessibilityRole="button" accessibilityHint={t.sendAwayHint} onPress={sendAway}
                  style={({ pressed }) => [styles.stripButton, pressed && styles.pressed]}>
                  <Text style={styles.stripButtonText}>{t.sendAwayShort}</Text>
                </Pressable>
              ) : null}
              <Pressable testID="visit-wait" accessibilityRole="button" onPress={wait} style={({ pressed }) => [styles.stripButton, pressed && styles.pressed]}>
                <Text style={styles.stripButtonText}>{v.waitMinutes !== undefined ? t.waitFor(v.waitMinutes) : t.waitShort}</Text>
              </Pressable>
            </View>
          </View>
        ) : stepOut ? (
          <View style={styles.strip}>
            <Text style={[styles.stripText, styles.stripLine]}>{t.urgentWaiting}</Text>
            <Pressable testID="visit-step-out" accessibilityRole="button" accessibilityHint={t.stepOutHint} onPress={sendAway}
              style={({ pressed }) => [styles.stripButton, pressed && styles.pressed]}>
              <Text style={styles.stripButtonText}>{t.stepOut}</Text>
            </Pressable>
          </View>
        ) : null}
        {bottom}
      </View>

      {openedGroup && <ReadyResult group={openedGroup} close={() => {
        // Одно прочитанное уведомление освобождает место беседе. Остальные
        // результаты, сообщения смены и срочные сигналы нужно оставить.
        if (tab === 'ask' && !v.alarm && !v.urgent && ready.length === 1 && ready[0]?.key === openedGroup.key) {
          setHeard(v.meanwhile);
        }
        setOpenedResult(undefined);
      }} />}
      {waiting && showTimes && (
        <Sheet testID="pending-times" visible onClose={() => setShowTimes(false)} closeTitle={t.gotIt}>
          <H>{t.pendingDetails}</H>
          {v.pending.map((item, i) => (
            <P key={i}>{t.pendingAt(item.at, item.name)}</P>
          ))}
        </Sheet>
      )}
      <TermSheet term={term} onClose={() => setTerm(null)} label={t.whatIsIt} closeTitle={t.gotIt} />
    </Screen>
    </CaseImagesContext.Provider>
  );
}

/**
 * Шапка пациента — закреплена (0.6.0): портрет, кто он, кем работает, время и потраченное; сроки по рекомендации (часть
 * 37) — строкой: срочное видно с любой вкладки. Жалобы — со слов пациента, в две строки; касание раскрывает их целиком,
 * а у раскрытых — справка о каждой.
 */
function Head({ v, readOnly, open, onToggle }: {
  v: VisitView; readOnly?: { note: string; portrait?: StaffPortrait }; open: boolean; onToggle: () => void;
}) {
  const styles = useStyles();
  const t = T.spikes.patient;
  // При крупном шрифте оставляем место для ответа даже при двух полосах
  // результатов. Имя, возраст и работа доступны целиком из той же шапки.
  const { height, fontScale } = useWindowDimensions();
  const compact = height < 540 * fontScale * useSettings().textScale && v.complaints.length > 0;
  const identity = (
    <View style={styles.row}>
      <Portrait seed={v.portrait.key} sex={v.portrait.sex} age={v.portrait.age} size={compact ? 36 : 48} />
      <View style={styles.headText}>
        <Text numberOfLines={compact ? 1 : undefined} style={compact ? styles.compactTitle : styles.title}>{v.title}</Text>
        <Text style={styles.meta}>
          {/* кем работает — с регистратуры (0.5.10) */}
          {v.job && !compact ? <Text testID="visit-job">{v.job}</Text> : null}
          {v.job && !compact ? ' · ' : null}
          {/* «Скупой главврач» (часть 91): потрачено — из скольких */}
          <Text testID="visit-clock" style={styles.mono}>
            {`${v.clock} · ${t.spentShort(v.minutesSpent, v.budget ? T.challenges.budget(T.common.rub(v.money), T.common.rub(v.budget.of)) : T.common.rub(v.money))}`}
          </Text>
        </Text>
      </View>
    </View>
  );
  return (
    <View style={styles.head}>
      {v.complaints.length ? (
        <Pressable testID="visit-complaints" accessibilityRole="button" aria-expanded={open} accessibilityHint={t.complaintsMore}
          onPress={onToggle} style={({ pressed }) => [styles.patient, pressed && styles.pressed]}>
          {identity}
          <View style={styles.row}>
            <Text numberOfLines={compact ? 1 : 2} style={styles.said}>{v.complaints.map(c => `«${c.text}»`).join(' · ')}</Text>
            <Text style={styles.toggle}>{`${t.complaints} ›`}</Text>
          </View>
        </Pressable>
      ) : (
        <>
          {identity}
          <Text testID="visit-checkup" style={styles.meta}>{t.checkup(v.portrait.sex === 'f')}</Text>
        </>
      )}
      {open && v.complaints.length > 0 && <ReadReply complaints={v.complaints} fullName={compact ? v.title : undefined} job={compact ? v.job : undefined} close={onToggle} />}
      {/* срок по рекомендации, который ещё идёт, — справка: ЭКГ при боли в груди в первые 10 минут; сделанные — на «Карте» */}
      {v.targets?.map((x, i) => (x.done ? null : <Text key={i} testID={`visit-target-${i}`} style={styles.target}>{x.text}</Text>))}
      {/* приём ведёт нанятый врач — строкой во всю ширину, с его портретом (0.5.7) */}
      {readOnly ? (
        <View style={styles.colleague}>
          {readOnly.portrait ? <Portrait {...readOnly.portrait} size={32} /> : null}
          <View style={styles.headText}>
            <Text testID="visit-colleague" style={styles.meta}>{readOnly.note}</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/** Выявил ли обследование хоть что-то: признак показан (в том числе ложно). */
const found = (g: ResultGroup) => g.lines.some((l: Line) => l.shown);

/**
 * Результаты одного обследования в «Известно». Раскрытое — все строки; свёрнутое — только то,
 * что нашли, и «ещё N без особенностей», касание раскрывает (отзыв на 0.0.37: меньше листать).
 */
function KnownGroup({ g, open, onToggle, explain, onLayout }: {
  g: ResultGroup; open: boolean; onToggle?: () => void; explain: (info: TermInfo) => void; onLayout?: (e: LayoutChangeEvent) => void;
}) {
  const styles = useStyles();
  const t = T.spikes.patient;
  const lines = open ? g.lines : g.lines.filter(l => l.shown || l.conflictingReply);
  const hidden = g.lines.length - lines.length;
  return (
    <View testID={g.fresh ? 'visit-fresh' : undefined} onLayout={onLayout} style={[styles.group, g.fresh && styles.groupFresh]}>
      {g.fresh && <ArrivalMark />}
      <View style={styles.groupHead}>
        <Text style={styles.groupTitle}>{`${g.name} · ${t.at(g.at)}`}</Text>
        {g.fresh && <Text style={styles.badge}>{t.fresh}</Text>}
      </View>
      {g.unclear && <P testID={`known-unclear-${g.exam}`}>{g.unclear}</P>}
      {g.image && <ResultPicture image={g.image} title={g.name} lines={g.lines} marks={g.marks} />}
      <Readings id={g.exam} lines={lines} explain={explain}>
        {hidden > 0 && onToggle && <Chip testID={`more-${g.exam}`} text={t.moreQuiet(hidden)} icon={{ icon: examIcon(g.exam), state: 'absent' }} onPress={onToggle} />}
        {open && !g.fresh && onToggle && found(g) && g.lines.some(l => !l.shown) && <Chip text={t.collapse} onPress={onToggle} />}
      </Readings>
      {open && g.changes && <MeasurementLink key={g.key} group={g} />}
    </View>
  );
}

/** «×» полосы над картой (часть 105): закрыть её. */
function CloseStrip({ testID, label, onPress }: { testID: string; label: string; onPress: () => void }) {
  const styles = useStyles();
  return (
    <Pressable testID={testID} accessibilityRole="button" accessibilityLabel={label} onPress={onPress}
      style={({ pressed }) => [styles.stripClose, pressed && styles.pressed]}>
      <Text style={styles.stripCloseText}>×</Text>
    </Pressable>
  );
}

const useStyles = makeStyles(t => ({
  // на широком экране — колонкой посередине, как остальные экраны
  page: { flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center' },
  head: { gap: space.xs, paddingHorizontal: space.l, paddingVertical: space.s, backgroundColor: t.colors.card, borderBottomWidth: 1, borderBottomColor: t.colors.edge },
  row: { flexDirection: 'row', gap: space.m, alignItems: 'center' },
  headText: { flex: 1, gap: 2 },
  compactTitle: { fontFamily: t.fonts.title, fontSize: 15, lineHeight: 19, fontWeight: '700', color: t.colors.ink },
  title: { fontFamily: t.fonts.title, fontSize: 17, lineHeight: 21, fontWeight: '700', color: t.colors.ink },
  meta: { fontSize: 13, lineHeight: 18, color: t.colors.muted },
  mono: { fontFamily: t.fonts.mono, color: t.shape.ruled ? t.colors.muted : t.colors.info },
  target: { fontSize: 13, lineHeight: 18, fontWeight: '700', color: t.colors.ink },
  colleague: { flexDirection: 'row', gap: space.s, alignItems: 'center' },
  patient: { minHeight: touch, gap: space.xs },
  said: { flex: 1, fontFamily: t.fonts.title, fontStyle: 'italic', fontSize: 15, lineHeight: 20, color: t.colors.ink },
  toggle: { fontSize: 13, lineHeight: 20, color: t.colors.accent, fontWeight: '700' },
  likely: {
    flexDirection: 'row', gap: space.s, alignItems: 'center', paddingLeft: space.l, paddingRight: space.xs,
    backgroundColor: t.colors.accentSoft, borderBottomWidth: 1, borderBottomColor: t.colors.edge,
  },
  parts: { paddingHorizontal: space.l, paddingTop: space.s },
  likelyText: { flex: 1, fontSize: 13, lineHeight: 18, color: t.colors.ink },
  meanwhile: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: space.l, paddingRight: space.xs, paddingVertical: space.xs + 2,
    backgroundColor: t.colors.fresh, borderBottomWidth: 1, borderBottomColor: t.colors.freshLine,
  },
  stripMain: { flex: 1, gap: 2, minHeight: touch, justifyContent: 'center' },
  // «×» полосы (часть 105): в строку высотой — полоса от него не растёт; касание с hitSlop — 56 × 48 dp (NFR-ACC-1)
  stripClose: { alignSelf: 'center', width: touch, height: touch, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
  stripCloseText: { fontSize: 23, lineHeight: 26, color: t.colors.muted },
  meanwhileLabel: { fontWeight: '700' },
  messages: { flex: 1, maxHeight: touch * 3 },
  messageList: { gap: space.xs, justifyContent: 'center', minHeight: touch },
  openReport: { minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: space.s },
  subject: { flex: 1, fontWeight: '700' },
  openLabel: { fontSize: 14, fontWeight: '700', color: t.colors.accent },
  footer: { paddingHorizontal: space.l, paddingVertical: space.s, borderTopWidth: 1, borderTopColor: t.colors.edge, backgroundColor: t.colors.bg },
  strip: {
    flexDirection: 'row', alignItems: 'center', gap: space.s, paddingLeft: space.l, paddingRight: space.s, paddingVertical: space.xs + 2,
    backgroundColor: t.colors.fresh, borderTopWidth: 1, borderTopColor: t.colors.freshLine,
  },
  stripTall: { flexDirection: 'column', alignItems: 'stretch' },
  stripText: { flexGrow: 1, flexShrink: 1, minWidth: 0, gap: 2 },
  pending: { minHeight: touch, minWidth: touch, justifyContent: 'center' },
  pendingHead: { fontSize: 13, fontWeight: '700', lineHeight: 18, color: t.colors.accent },
  stripLine: { fontSize: 13, lineHeight: 18, color: t.colors.ink },
  stripUrgent: { fontWeight: '700' },
  stripButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.xs },
  stripButton: {
    minHeight: touch, justifyContent: 'center', paddingHorizontal: space.m, borderRadius: t.shape.radius, borderWidth: 1.5,
    borderColor: t.colors.freshLine, backgroundColor: t.colors.card,
  },
  stripButtonText: { fontSize: 13, fontWeight: '700', color: t.colors.ink },
  // бланк направления: строки — столбцом; «Отправить» — главной кнопкой полосы
  form: { gap: space.s },
  orderBar: { backgroundColor: t.colors.accentSoft, borderTopColor: t.colors.accent },
  sendButton: { minWidth: 120, alignItems: 'center', backgroundColor: t.colors.accent, borderColor: t.colors.accent },
  sendText: { fontSize: 15, color: t.colors.onAccent },
  sendOff: { opacity: 0.45 },
  hint: { flexDirection: 'row', gap: space.s, alignItems: 'center' },
  label: { fontSize: 13, fontWeight: '700', letterSpacing: 1.2, color: t.colors.muted, textTransform: 'uppercase', marginTop: space.s },
  knownHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: space.s },
  freshCount: { fontSize: 13, fontWeight: '700', color: t.colors.accent },
  group: { gap: space.s, paddingVertical: space.s, paddingHorizontal: space.s, borderRadius: t.shape.radius, borderWidth: 1, borderColor: 'transparent' },
  groupFresh: { backgroundColor: t.colors.fresh, borderColor: t.colors.freshLine },
  groupHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s },
  groupTitle: { flex: 1, fontSize: 13, fontWeight: '600', color: t.colors.muted },
  badge: { fontSize: 12, fontWeight: '700', color: t.colors.onYellow, backgroundColor: t.colors.yellow, borderRadius: 10, paddingHorizontal: space.s, paddingVertical: 2, overflow: 'hidden' },
  chevron: { fontSize: 14, color: t.colors.muted },
  pressed: { opacity: 0.7 },
  quiet: { flexDirection: 'row', alignItems: 'center', gap: space.s, minHeight: touch, paddingHorizontal: space.s, borderRadius: t.shape.radius, backgroundColor: t.colors.chip },
  quietText: { flex: 1, fontSize: 13, color: t.colors.muted },
}));
