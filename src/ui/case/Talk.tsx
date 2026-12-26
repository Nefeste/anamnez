// «Спросить» беседой (spec 2026-10-patient-card, 0.6.0; решение владельца по вопросу 43): «чтобы было похоже на диалог,
// где врач выбирает что спросить и далее пациент рассказывает». Лента — вопрос врача и реплика пациента, по порядку;
// вопросы — внизу, над вкладками: «О жалобах» и «О жизни».
import { type ReactNode, useRef, useState } from 'react';
import { type GestureResponderEvent, type LayoutChangeEvent, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { T } from '@/i18n';
import { targetOf } from '@/state/replay';
import { useSettings } from '@/state/settings';
import { examInfo, examTerm, findingInfo, lifeHistory, type Line, type ResultGroup, type TermInfo, type VisitView } from '@/state/caseView';
import { examIcon } from '@/ui/itemIcons';
import { RowIcon } from '@/ui/RowIcon';
import { QuestionPicker } from './QuestionPicker';
import { ArrivalMark } from './ArrivalMark';
import { AnswerNotes } from './AnswerNotes';
import { makeStyles, space, touch } from '@/ui/theme';
import { Text, TextInput } from '../text';
import { matchesQuery } from '@/state/encyclopedia';
import { H, P, Sheet } from '../components';
import { byTopic, directAnswers, historyReply, joinSaid, paragraphs, replyOf, sectionsOf } from './reply';

/** Вопрос врача — живой речью; нет такого — названием расспроса. */
const question = (id: string) => T.spikes.talk.questions[id] ?? examInfo(id).name;

type RowBox = { y: number; height: number };

/**
 * Лента заданных вопросов. Сохраняем порядок фраз, в том числе отрицание
 * рядом с расходящимся уточнением. Вся реплика открывает лист со справками.
 */
export function Talk({ v, asks, selected, onRow, board }: {
  board?: () => void;
  v: VisitView; asks: ReadonlySet<string>;
  selected?: { exam: string; ids: string[]; focus?: string }; onRow: (exam: string, box: RowBox) => void;
}) {
  const [full, setFull] = useState<string>();
  const styles = useStyles();
  const { height: screenHeight, fontScale } = useWindowDimensions();
  // Когда ответ занимает всё окно беседы, вход в подробности должен быть виден сразу.
  const compact = screenHeight < 620 * fontScale * useSettings().textScale;
  // При крупном тексте вопрос и ответ вместе могут быть выше окна беседы.
  // Выровнять сам ответ. Два onLayout могут приходить в любом порядке.
  const positions = useRef(new Map<string, { pair?: RowBox; reply?: RowBox }>());
  const place = (g: ResultGroup, part: 'pair' | 'reply', e: LayoutChangeEvent) => {
    const { y, height } = e.nativeEvent.layout;
    const row = positions.current.get(g.key) ?? {};
    row[part] = { y, height };
    positions.current.set(g.key, row);
    if (row.pair && (row.reply || !g.lines.length)) {
      onRow(g.exam, { y: row.pair.y + (row.reply?.y ?? 0), height: row.reply?.height ?? row.pair.height });
    }
  };
  const t = T.spikes.talk;
  // «Известно» — новые сверху; беседа — по порядку; из карты («Нелюдимый врач», часть 91) — не беседа
  const asked = [...v.groups].reverse().filter(g => asks.has(g.exam) && !g.card);
  if (asked.length === 0) return null;
  return (
    <View style={styles.chat}>
      {asked.map(g => {
        const highlights = selected?.exam === g.exam ? selected.ids : [];
        const { said, more } = replyOf(g.lines, false);
        const check = g.lines.some(l => l.conflictingReply);
        // Ответ может сузиться с появлением результата другой пробы.
        const first = compact || check;
        const hint = <Text testID={`reply-hint-${g.exam}`} style={styles.more}>{check ? T.choices.checkStory : more > 0 ? t.moreNo(more) : t.explainReply}</Text>;
        return (
          <View key={g.key} testID={`done-${g.exam}`} onLayout={e => place(g, 'pair', e)} style={styles.pair}>
            <View style={styles.doc}>
              <Text style={styles.when}>{g.at}</Text>
              <Text style={styles.docText}>{question(g.exam)}</Text>
            </View>
            {g.lines.length || g.conflict?.length ? (
              <Pressable testID={`more-${g.exam}`} accessibilityRole="button" aria-expanded={full === g.key} onPress={() => setFull(g.key)}
                onLayout={e => place(g, 'reply', e)}
                style={({ pressed }) => [styles.pt, compact && styles.room, g.fresh && styles.ptFresh, pressed && styles.pressed]}>
                {first && hint}
                {g.fresh && <ArrivalMark />}
                {paragraphs(said).map((part, j) => (
                  <Text key={j} testID={`said-${part[0].shown ? 'yes' : 'no'}-${g.exam}${j > 1 ? '-' + j : ''}`}
                    style={[styles.ptText, compact && styles.closeText, !part.some(l => l.conflictingReply) && (part[0].shown ? styles.found : styles.no)]}>
                    {joinSaid(part.map(l => l.text)).join(' ')}
                  </Text>
                ))}
                {g.unclear && g.exam !== 'exam.ask_onset' && (
                  <Text testID={`unclear-${g.exam}`} style={styles.advice}>{g.unclear}</Text>
                )}
                {!first && hint}
              </Pressable>
            ) : <Text style={styles.ptText}>{t.nothing}</Text>}
            {full === g.key && <ReadReply group={g} board={board} selected={highlights} focus={selected?.exam === g.exam ? selected.focus : undefined} close={() => setFull(undefined)} />}
          </View>
        );
      })}
    </View>
  );
}

function Chapter({ title, fold, testID, children }: {
  title: string; fold?: boolean; testID: string; children: ReactNode;
}) {
  const [open, change] = useState(false);
  const styles = useStyles();
  return (
    <View testID={testID} style={styles.section}>
      {fold ? (
        <Pressable accessibilityRole="button" aria-expanded={open} testID={testID + '-toggle'}
          onPress={() => change(!open)} style={({ pressed }) => [styles.topic, pressed && styles.pressed]}>
          <Text style={[styles.sectionName, styles.grow]}>{title}</Text>
          <Text aria-hidden style={styles.symbol}>{open ? '−' : '+'}</Text>
        </Pressable>
      ) : !!title && <Text style={styles.sectionName}>{title}</Text>}
      {(!fold || open) && children}
    </View>
  );
}

type ChapterInfo = { name: string; title: string; lines: ResultGroup['lines']; fold?: boolean };

function replySections(group: ResultGroup, selected: string[], focus?: string): ChapterInfo[] {
  const first = group.exam === 'exam.ask_onset' ? group.lines.filter(l => l.f === 'sym.abrupt_onset') : [];
  const topics = directAnswers(group.lines);
  const { said } = replyOf(group.lines, false);
  const highlights = focus ? [focus, ...selected] : selected;
  const extra = group.lines.length > 12
    ? group.lines.filter(l => !l.shown && !said.includes(l) && !highlights.includes(l.f) && !topics.includes(l)) : [];
  const groups = sectionsOf(group.lines.filter(l => !first.includes(l) && !topics.includes(l) && !extra.includes(l)), highlights);
  const titles = T.spikes.talk.sections;
  const rest: ChapterInfo[] = (Object.keys(groups) as (keyof typeof groups)[]).map(k => ({ name: k, title: titles[k], lines: groups[k] }));
  for (const topic of byTopic(extra)) {
    rest.push({ name: 'topic-' + topic.name, title: T.spikes.talk.topics[topic.name], lines: topic.rows, fold: true });
  }
  if (topics.length) return [{ name: 'subject', title: T.spikes.talk.subject, lines: topics }, ...rest];
  return first.length ? [{ name: 'onset', title: T.choices.onTime, lines: first }, ...rest] : rest;
}

// Касание спорной фразы сначала отделяет слова пациента от статьи.
// Диагнозы и назначения из статьи появляются только по явному запросу.
function ReplyHelp({ line, info }: { line: Line; info: TermInfo }) {
  const styles = useStyles();
  const [article, open] = useState(false);
  return (
    <View testID="reply-help" style={styles.detailHelp}>
      {line.conflictingReply && (
        <>
          <P>{T.choices.termOnly}</P>
          <Pressable testID="reply-article" accessibilityRole="button" aria-expanded={article} onPress={() => open(!article)}
            style={({ pressed }) => [styles.rest, pressed && styles.pressed]}>
            <Text style={styles.restText}>{article ? T.spikes.talk.less : T.choices.term}</Text>
          </Pressable>
        </>
      )}
      {(!line.conflictingReply || article) && (
        <>
          <Text style={styles.sectionName}>{line.shown ? info.title : T.spikes.talk.absentHelp(info.title)}</Text>
          {info.text.map((x, j) => <P key={j}>{x}</P>)}
          {info.list && <P muted>{`${info.list.label} · ${info.list.items.join(', ')}`}</P>}
        </>
      )}
    </View>
  );
}

/** Длинный ответ открывается поверх беседы. Вкладка, оставшееся ожидание и место в ленте сохраняются. */
export function ReadReply(props: { close: () => void; board?: () => void } & (
  { group: ResultGroup; selected: string[]; focus?: string } | { complaints: VisitView['complaints']; fullName?: string; job?: string }
)) {
  const t = T.spikes.talk;
  const styles = useStyles();
  const [shown, setShown] = useState<string>();
  const [query, search] = useState('');
  const patient = T.spikes.patient;
  const fromHeader = 'complaints' in props;
  const onset = !fromHeader && props.group.exam === 'exam.ask_onset';
  const groups: ChapterInfo[] = fromHeader ? [{ name: 'complaints', title: '', lines: props.complaints }]
    : replySections(props.group, props.selected, props.focus);
  const disputed = !fromHeader && props.group.lines.some(l => l.conflictingReply);
  const searchable = !fromHeader && props.group.lines.length > 12;
  const key = query.trim();
  const sections = !searchable || !key ? groups : groups.map(section => ({
    ...section, lines: section.lines.filter(l => matchesQuery(key, l.text) || matchesQuery(key, findingInfo(l.f).title)),
  }));
  return (
    <Sheet visible testID={fromHeader ? 'complaints-sheet' : 'reply-sheet'} onClose={props.close}
      closeTitle={fromHeader ? patient.complaintsLess : t.returnToChat}>
      <H>{fromHeader ? patient.complaints : question(props.group.exam)}</H>
      {fromHeader && props.fullName && <P testID="complaint-identity">{props.fullName}</P>}
      {fromHeader && props.job && <P testID="visit-job" muted>{props.job}</P>}
      {disputed && (
        <View testID="reply-source" style={styles.source}>
          <Text style={styles.sectionName}>{T.choices.heard}</Text>
          <P>{T.choices.uncertainReport}</P>
          {props.board && (
            <Pressable testID="reply-board" accessibilityRole="button" onPress={() => { props.close(); props.board?.(); }}
              style={({ pressed }) => [styles.board, pressed && styles.pressed]}>
              <Text style={styles.sectionName}>{T.choices.toBoard}</Text>
              <Text style={styles.advice}>{T.choices.verify}</Text>
            </Pressable>
          )}
        </View>
      )}
      {searchable && (
        <TextInput testID="reply-search" value={query} placeholder={T.choices.searchReply} accessibilityLabel={T.choices.searchReply}
          autoCorrect={false} returnKeyType="search" clearButtonMode="while-editing"
          onChangeText={text => { setShown(undefined); search(text); }} style={styles.search} />
      )}
      {!fromHeader && !onset && !key && <AnswerNotes group={props.group} prefix="reply" />}
      {!disputed || key ? <P muted>{sections.some(s => s.lines.length) ? t.findingHelp : T.choices.noReplyMatch}</P> : null}
      {sections.map(({ name, title, lines, fold }) => lines.length ? (
        <Chapter key={name} testID={`reply-${name}`} title={disputed && name === 'subject' ? '' : title} fold={fold && !key}>
          {lines.map((l, i) => {
            const expanded = shown === l.f;
            const info = expanded ? findingInfo(l.f) : undefined;
            return (
              <View key={`${l.f}:${i}`}>
                <Pressable accessibilityRole="button" testID={`${fromHeader ? 'complaint' : 'detail'}-${l.f}`} aria-expanded={expanded}
                  style={({ pressed }) => [styles.detail, pressed && styles.pressed]}
                  onPress={() => setShown(expanded ? undefined : l.f)}>
                  <Text style={[styles.detailText, l.shown && !l.conflictingReply && styles.found]}>{l.text}</Text>
                  <Text aria-hidden style={styles.symbol}>{expanded ? '−' : '+'}</Text>
                </Pressable>
                {info && <ReplyHelp line={l} info={info} />}
              </View>
            );
          })}
        </Chapter>
      ) : null)}
      {!fromHeader && onset && <AnswerNotes group={props.group} prefix="reply" />}
    </Sheet>
  );
}

/**
 * Вопросы — внизу вкладки, под большим пальцем: заданные уходят в ленту. Долгое касание — что это за вопрос, как «?» у
 * обследований. «Практикант» — сначала то, что относится к жалобе, остальное — свёрнуто.
 */
function AnswerHistory({ groups, close }: { groups: ResultGroup[]; close: () => void }) {
  const [open, setOpen] = useState<string>();
  const styles = useStyles();
  const t = T.spikes.talk;
  const conflict = groups.find(g => g.conflict);
  return (
    <Sheet visible testID="talk-history" onClose={close} closeTitle={t.returnToChat}>
      <H>{t.historyHeading}</H>
      {groups.map(g => {
        const { said, additional, groups: topics } = historyReply(g.lines);
        const expanded = open === g.key;
        return (
          <View key={g.key} testID={`entry-${g.exam}`} style={styles.entry}>
            <Text style={styles.sectionName}>{t.entry(g.at, question(g.exam))}</Text>
            <P testID={`entry-main-${g.exam}`}>{joinSaid(said.map(l => l.text)).join(' ') || t.nothing}</P>
            {g.paired && g !== conflict && <AnswerNotes group={g} prefix={`history-${g.key}`} compact />}
            {g === conflict && <AnswerNotes group={g} prefix="history" />}
            {additional.length > 0 && (
              <Pressable testID={`entry-toggle-${g.exam}`} accessibilityRole="button" aria-expanded={open === g.key}
                style={({ pressed }) => [styles.rest, pressed && styles.pressed]}
                onPress={() => setOpen(open === g.key ? undefined : g.key)}>
                <Text style={styles.restText}>{expanded ? t.less : t.moreNo(additional.length)}</Text>
              </Pressable>
            )}
            {expanded && (topics.length ? topics.map(part => (
              <Chapter key={part.name} title={t.topics[part.name]} fold testID={`entry-${g.exam}-${part.name}`}>
                {part.rows.map((l, i) => <P key={i}>{l.text}</P>)}
              </Chapter>
            )) : <View testID={`entry-more-${g.exam}`} style={styles.section}>
              {additional.map((l, i) => <P key={i}>{l.text}</P>)}
            </View>)}
          </View>
        );
      })}
    </Sheet>
  );
}

export function Questions({ v, opening, ids, rest, restOpen, onRest, onAsk, explain }: {
  v: VisitView; opening: boolean; ids: readonly string[]; rest: readonly string[]; restOpen: boolean; onRest: () => void;
  onAsk: (id: string, event?: GestureResponderEvent) => void; explain: (info: TermInfo) => void;
}) {
  const styles = useStyles();
  const [history, setHistory] = useState(false);
  const [picker, showPicker] = useState(false);
  const groups = v.groups.filter(g => !g.card && (ids.includes(g.exam) || rest.includes(g.exam)));
  // Пока лента пуста, показываем больше вопросов. При двух ответах можно открыть их рядом.
  const { height, fontScale } = useWindowDimensions();
  const size = useSettings().textScale * fontScale;
  const tight = height < 540 * size && v.pending.length > 0;
  const crowded = tight && v.meanwhile.length > 0;
  const panelHeight = Math.max(110, Math.round(height * (crowded ? 0.23 : tight ? 0.27 : 0.3) / Math.max(1, size)));
  const t = T.spikes.talk;
  const p = T.spikes.patient;
  const left = [...ids, ...(restOpen ? rest : [])].filter(id => !v.done.includes(id));
  const parts = [
    { key: 'complaints', title: t.aboutComplaints, list: left.filter(id => !lifeHistory(id)) },
    { key: 'life', title: t.aboutLife, list: left.filter(lifeHistory) },
  ].filter(x => x.list.length > 0);
  const restLeft = rest.filter(id => !v.done.includes(id)).length;
  if (parts.length === 0 && restLeft === 0 && groups.length < 2) return null;
  return (
    <View style={[styles.panel, opening ? styles.opening : { maxHeight: panelHeight }]}>
      {!opening && groups.length > 0 && (
        <View style={styles.tools}>
          <Pressable testID="talk-compare" accessibilityRole="button" accessibilityLabel={t.compareAnswers(groups.length)}
            aria-expanded={history} onPress={() => setHistory(true)} style={({ pressed }) => [styles.compare, pressed && styles.pressed]}>
            <Text style={styles.more}>{groups.length > 1 && size <= 1 ? t.compareAnswers(groups.length) : T.choices.answers(groups.length)}</Text>
          </Pressable>
          {(left.length > 0 || restLeft > 0) && (
            <Pressable testID="question-list" accessibilityRole="button" accessibilityLabel={T.choices.list} aria-expanded={picker}
              onPress={() => showPicker(true)} style={({ pressed }) => [styles.choose, pressed && styles.pressed]}>
              <Text style={styles.more}>{T.choices.openList}</Text>
            </Pressable>
          )}
        </View>
      )}
      {picker && <QuestionPicker v={v} ids={ids} rest={rest} restOpen={restOpen}
        close={() => showPicker(false)} ask={onAsk} />}
      {history && groups.length > 0 && <AnswerHistory groups={groups} close={() => setHistory(false)} />}
      {/* край прокрутки затухает (Android): срезанный сверху вопрос читается как прокрутка, а не наезд (Ш4, часть 105) */}
      <ScrollView style={styles.panelScroll} contentContainerStyle={styles.panelContent} testID="talk-questions" fadingEdgeLength={24}>
        {opening && (v.previousVisit && v.replayAim
          ? <Text testID="retry-objective" style={styles.empty}>{targetOf(v.replayAim, v.previousVisit, v)}</Text>
          : <Text testID="talk-intro" style={styles.empty}>{t.empty}</Text>)}
        {parts.map(x => (
          <View key={x.key} style={styles.part}>
            <Text style={styles.label}>{x.title}</Text>
            <View style={styles.row}>
              {x.list.map(id => {
                const why = v.unavailable[id];
                const info = examInfo(id);
                const min = v.minutes?.[id] ?? info.minutes;
                return (
                  <Pressable key={id} testID={`exam-${id}`} accessibilityRole="button" disabled={!!why} accessibilityHint={why ?? t.helpHint}
                    accessibilityActions={[{ name: 'longpress', label: p.whatIsIt }]}
                    onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'longpress') explain(examTerm(id)); }}
                    onPress={() => onAsk(id)} onLongPress={() => explain(examTerm(id))}
                    style={({ pressed }) => [styles.q, !!why && styles.qOff, pressed && styles.pressed]}>
                    {/* значок вопроса (0.6.8) — о чём он; ответа ещё нет — серым пунктиром с «?» */}
                    <View style={styles.qRow}>
                      <RowIcon icon={examIcon(id)} state="unknown" size={18} testID="ic-unknown" />
                      <Text style={[styles.qText, styles.qTextIcon]}>
                        {question(id)}
                        <Text style={styles.qCost}>{` ${p.cost(min, info.cost)}`}</Text>
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
        {restLeft > 0 ? (
          <Pressable testID="visit-rest-ask" accessibilityRole="button" aria-expanded={restOpen} onPress={onRest} style={({ pressed }) => [styles.rest, pressed && styles.pressed]}>
            <Text style={styles.restText}>{restOpen ? t.restHide : t.restShow(restLeft)}</Text>
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(t => ({
  opening: { flex: 1, borderTopWidth: 0 },
  empty: { fontSize: 15, lineHeight: 21, color: t.colors.ink, backgroundColor: t.colors.bg, borderRadius: t.shape.radius, padding: space.s },
  chat: { gap: space.m },
  tools: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: t.colors.accentSoft },
  compare: { minHeight: touch, flex: 1, paddingHorizontal: space.m, justifyContent: 'center' },
  choose: { minHeight: touch, maxWidth: '50%', paddingHorizontal: space.m, justifyContent: 'center',
    borderLeftWidth: 1, borderLeftColor: t.colors.edge },
  entry: { gap: space.xs, borderRadius: t.shape.radius, backgroundColor: t.colors.bg, padding: space.m },
  advice: { fontSize: 13, lineHeight: 18, color: t.colors.muted },
  search: { minHeight: touch, paddingHorizontal: space.m, borderWidth: 1, borderColor: t.colors.line,
    borderRadius: t.shape.radius, backgroundColor: t.colors.bg, fontSize: 16, color: t.colors.ink },
  section: { gap: space.xs },
  grow: { flex: 1 },
  topic: { minHeight: touch, flexDirection: 'row', alignItems: 'center', gap: space.s,
    backgroundColor: t.colors.accentSoft, paddingHorizontal: space.m, borderRadius: t.shape.radius },
  sectionName: { fontSize: 15, lineHeight: 20, color: t.colors.accent, fontWeight: '700' },
  detail: {
    flexDirection: 'row', alignItems: 'center', minHeight: touch, gap: space.s, padding: space.s,
    borderRadius: t.shape.radius, backgroundColor: t.colors.bg,
  },
  detailText: { flex: 1, fontSize: 16, lineHeight: 22, color: t.colors.ink },
  source: { gap: space.xs },
  board: { minHeight: touch, gap: space.xs, padding: space.m, borderRadius: t.shape.radius, backgroundColor: t.colors.accentSoft },
  detailHelp: { gap: space.xs, padding: space.m, backgroundColor: t.colors.accentSoft },
  symbol: { fontSize: 21, fontWeight: '700', color: t.colors.accent },
  pair: { gap: space.xs },
  // вопрос врача — справа, цветом главной кнопки; реплика пациента — слева, курсивом, как жалобы
  doc: {
    alignSelf: 'flex-end', maxWidth: '86%', paddingHorizontal: space.m, paddingVertical: space.s, gap: 2,
    backgroundColor: t.colors.accent, borderRadius: 14, borderBottomRightRadius: 4,
  },
  when: { fontFamily: t.fonts.mono, fontSize: 11, color: t.colors.onAccentHint },
  docText: { fontSize: 15, lineHeight: 20, color: t.colors.onAccent },
  pt: {
    minWidth: touch, minHeight: touch, alignSelf: 'flex-start', maxWidth: '90%', paddingHorizontal: space.m, paddingVertical: space.s, gap: space.xs,
    backgroundColor: t.colors.card, borderWidth: 1, borderColor: t.colors.edge, borderRadius: 14, borderBottomLeftRadius: 4,
  },
  // Оставляем обе части ответа на экране при крупном шрифте.
  room: { maxWidth: '100%', paddingHorizontal: space.s, paddingVertical: space.xs, gap: 2 },
  closeText: { lineHeight: 19 },
  ptFresh: { backgroundColor: t.colors.fresh, borderColor: t.colors.freshLine, borderLeftWidth: 3 },
  ptText: { fontFamily: t.fonts.title, fontStyle: 'italic', fontSize: 15, lineHeight: 21, color: t.colors.ink },
  found: { fontWeight: '700' },
  // Отрицание отличается от находки независимо от места в реплике.
  no: { color: t.colors.muted },
  more: { fontSize: 14, fontWeight: '700', color: t.colors.accent },
  // как панель места: сжимается, если с крупным текстом места меньше, — вкладки не уходят за край (NFR-ACC-1)
  // граница с беседой — заметная (Ш4, часть 105): две прокрутки встык не должны читаться как слой поверх слоя
  panel: { flexShrink: 1, backgroundColor: t.colors.card, borderTopWidth: 2, borderTopColor: t.colors.edge },
  panelScroll: { flexGrow: 0 },
  panelContent: { paddingHorizontal: space.l, paddingVertical: space.s, gap: space.s },
  part: { gap: space.xs },
  label: { fontSize: 12, fontWeight: '700', letterSpacing: 1.1, color: t.colors.muted, textTransform: 'uppercase' },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  q: {
    minHeight: touch, justifyContent: 'center', paddingHorizontal: space.m, paddingVertical: space.xs, maxWidth: '100%',
    borderRadius: 20, borderWidth: 1.5, borderColor: t.colors.accent, backgroundColor: t.colors.card,
  },
  qOff: { opacity: 0.45 },
  qRow: { flexDirection: 'row', alignItems: 'center', gap: space.xs + 2 },
  qTextIcon: { flexShrink: 1 },
  qText: { fontSize: 13.5, lineHeight: 18, fontWeight: '700', color: t.shape.stamp ? t.colors.accent : t.colors.ink },
  qCost: { fontFamily: t.fonts.mono, fontSize: 11.5, fontWeight: '400', color: t.colors.muted },
  rest: { minHeight: touch, justifyContent: 'center' },
  restText: { fontSize: 14, fontWeight: '700', color: t.colors.accent },
  pressed: { opacity: 0.7 },
}));
