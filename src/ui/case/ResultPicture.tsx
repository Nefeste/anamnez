// Снимки, лента, сектор УЗИ и срезы КТ в результатах приёма: рисунок по тому, что показало
// обследование, — как в спецификации карты пациента (рентген, ЭКГ, УЗИ, КТ, МРТ и ЭГДС кодом, ADR 0013). Снимок
// касанием открывается крупно (spec 2026-11-xray, ImageViewer.tsx); ЭКГ — нет: лента и так во всю ширину, а подписи
// отведений — текстом поверх.
import { useContext, useMemo, useRef, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { T } from '@/i18n';
import { ChestSlice } from '@/render/ChestSlice';
import { recordChestSlice } from '@/render/ct/chest';
import { recordHeadSlice } from '@/render/ct/head';
import { EcgCard } from './EcgCard';
import { recordEgdView } from '@/render/egd/view';
import { EgdView } from '@/render/EgdView';
import { HeadSlice } from '@/render/HeadSlice';
import { recordSpineSlice } from '@/render/mri/spine';
import { SpineSlice } from '@/render/SpineSlice';
import { recordUsSector } from '@/render/us/sector';
import { type UsImage, UsSector } from '@/render/UsSector';
import { Xray } from '@/render/Xray';
import { ABDOMEN_ASPECT, recordAbdomenXray } from '@/render/xray/abdomen';
import { radiograph } from './radiograph';
import { XrayAbdomen } from '@/render/XrayAbdomen';
import { XrayBone } from '@/render/XrayBone';
import { abdomenFindingsOf, chestFindingsOf, type ImageMark, type Line, type ResultGroup, type ResultImage } from '@/state/caseView';
import { space } from '@/ui/theme';
import { type CaseImages, CaseImagesContext } from './caseImages';
import { Button, H, P, type ScreenScroll, Sheet } from '@/ui/components';
import { MeasurementPanel } from './MeasurementPanel';
import { Readings } from './Readings';
import { useViewerBack } from './viewerBack';
import { ImageViewer, MarksOverlay, type ViewerPicture, ZoomBadge } from './ImageViewer';

/** Что рисует УЗИ по результату: вид и что нашли; вены ноги — линейным датчиком (часть 33а). */
function usImageOf(image: Extract<ResultImage, { kind: 'us' }>): UsImage {
  if (image.view === 'appendix') return { view: 'appendix', appendix: image.appendix ?? 0 };
  if (image.view === 'vein') return { view: 'vein', deep: image.deep ?? 0, superficial: image.superficial ?? 0, tear: image.tear ?? 0, arterial: image.arterial ?? 0 };
  if (image.view === 'kidney') return { view: 'kidney', pelvis: image.pelvis ?? 0, edema: image.edema ?? 0 };
  if (image.view === 'colon') return { view: 'colon', diverticulum: image.diverticulum ?? 0 };
  return { view: 'gallbladder', foci: { count: image.stones ?? 0, size: 0.5 }, wall: image.wall ?? 0, fluid: image.wall ? 0.4 : 0 };
}

/** Тот же рисунок для просмотра крупно: запись по ширине и высота к ширине. ЭКГ — без просмотра. */
export function viewerOf(image: ResultImage): ViewerPicture | undefined {
  switch (image.kind) {
    case 'xray':
    case 'bone': return radiograph(image);
    case 'abdomen': {
      const f = abdomenFindingsOf(image);
      return { record: w => recordAbdomenXray(w, f, image.seed), aspect: ABDOMEN_ASPECT };
    }
    case 'head':
      return { record: w => recordHeadSlice(w, image.findings, image.seed, image.mode ?? 'ct'), aspect: 1 };
    case 'chestCt':
      return { record: w => recordChestSlice(w, image.findings, image.seed), aspect: 1 };
    case 'egd':
      return { record: w => recordEgdView(w, image.findings, image.seed), aspect: 1 };
    case 'spine':
      return { record: w => recordSpineSlice(w, image.findings, image.seed), aspect: 1 };
    case 'us': {
      const f = usImageOf(image);
      return { record: w => recordUsSector(w, f, image.seed), aspect: 1 };
    }
    default:
      return undefined;
  }
}

/**
 * `marks` — где на снимке находки (spec 2026-11-xray-marks); `overlay` — контуры видны и на самом снимке в строке: в
 * разборе.
 */
// Просмотр из уведомления не меняет открытую вкладку, положение прокрутки или шаг.
// Для снимка используем то же задание и состояние разметки, что и в самой карте.
function viewerMarks(marks: readonly ImageMark[] | undefined, how: CaseImages) {
  return marks && marks.length > 0
    ? { marks, mode: how.mode, looked: how.looked, ...(how.look ? { onLook: how.look } : {}) }
    : undefined;
}

/** В журнале открывается тот же результат, даже если его уведомление уже прочитано. */
export function MeasurementLink({ group }: { group: ResultGroup }) {
  const [open, setOpen] = useState(false);
  if (!group.changes) return null;
  return (
    <>
      <Button testID={`history-${group.exam}`} kind="plain" title={T.choices.reportHistory} onPress={() => setOpen(true)} />
      {open && <ReadyResult group={group} close={() => setOpen(false)} />}
    </>
  );
}

export function ReadyResult({ group, close }: { group: ResultGroup; close: () => void }) {
  const pane = useRef<ScreenScroll>(null);
  const how = useContext(CaseImagesContext);
  const viewer = useMemo(() => group.image && viewerOf(group.image), [group.image]);
  useViewerBack(!viewer, close);
  if (viewer) return (
    <ImageViewer visible onClose={close} title={group.name} picture={viewer} lines={group.lines}
      marks={viewerMarks(group.marks, how)} />
  );
  return (
    <Sheet testID="ready-sheet" scrollRef={pane} visible onClose={close} closeTitle={T.spikes.patient.gotIt}>
      <H>{T.spikes.patient.pendingAt(group.at, group.name)}</H>
      {group.image && <ResultPicture image={group.image} title={group.name} lines={group.lines} />}
      <Readings key={group.key} id={`sheet-${group.exam}`} lines={group.lines} report={pane}
        comparison={group.changes && <MeasurementPanel key={group.key} changes={group.changes} lead={group.leaderAtResult} />} />
      {!group.lines.length && !group.image && <P>{T.choices.reportEmpty}</P>}
    </Sheet>
  );
}

export function ResultPicture({ image, title, lines, marks, overlay }: {
  image: ResultImage; title: string; lines: readonly Line[]; marks?: readonly ImageMark[]; overlay?: boolean;
}) {
  const { width } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const how = useContext(CaseImagesContext);
  // ширина группы результатов: экран без отступов экрана, карточки и группы; колонка — до 640
  const w = Math.round(Math.min(width, 640) - 2 * (space.l + space.l + space.s));
  // запись для просмотра — одна на снимок: иначе каждая перерисовка карты перезаписывала бы рисунок
  const viewer = useMemo(() => viewerOf(image), [image]);
  const inline = pictureOf(image, w);
  if (!viewer) return inline;
  // квадратные срезы и сектор — не шире колонки, посередине; снимки — во всю ширину
  const square = image.kind !== 'xray' && image.kind !== 'abdomen' && image.kind !== 'bone';
  return (
    <>
      <Pressable testID="result-open" accessibilityRole="button" accessibilityLabel={T.spikes.patient.viewer.open(title)}
        onPress={() => setOpen(true)} style={square ? { alignSelf: 'center' } : undefined}>
        {inline}
        {overlay && marks && <MarksOverlay marks={marks} w={w} aspect={viewer.aspect} />}
        <ZoomBadge />
      </Pressable>
      <ImageViewer visible={open} onClose={() => setOpen(false)} title={title} picture={viewer} lines={lines}
        marks={viewerMarks(marks, how)} />
    </>
  );
}

/** Рисунок в карте пациента — по виду обследования. */
function pictureOf(image: ResultImage, w: number) {
  if (image.kind === 'us') {
    return (
      <View testID="result-us" style={{ borderRadius: 6, overflow: 'hidden', alignSelf: 'center' }}>
        <UsSector width={Math.min(w, 360)} seed={image.seed} findings={usImageOf(image)} />
      </View>
    );
  }
  if (image.kind === 'abdomen') {
    // то, что нашёл рентгенолог, — крупно: серп газа и уровни должны быть видны на телефоне
    return (
      <View testID="result-xray-abdomen" style={{ borderRadius: 6, overflow: 'hidden' }}>
        <XrayAbdomen width={w} seed={image.seed} findings={abdomenFindingsOf(image)} />
      </View>
    );
  }
  if (image.kind === 'head') {
    // срез КТ (часть 40) — квадрат, не шире колонки сектора УЗИ: кровь у свода видна и на телефоне; МРТ (часть 50б) — тот
    // же срез в своём режиме
    return (
      <View testID={image.mode === 'mri' ? 'result-mri' : 'result-ct'} style={{ borderRadius: 6, overflow: 'hidden', alignSelf: 'center' }}>
        <HeadSlice width={Math.min(w, 360)} seed={image.seed} findings={image.findings} mode={image.mode ?? 'ct'} />
      </View>
    );
  }
  if (image.kind === 'chestCt') {
    // срез груди на КТ-ангиографии (часть 43а) — тот же квадрат, что у среза головы
    return (
      <View testID="result-ct-chest" style={{ borderRadius: 6, overflow: 'hidden', alignSelf: 'center' }}>
        <ChestSlice width={Math.min(w, 360)} seed={image.seed} findings={image.findings} />
      </View>
    );
  }
  if (image.kind === 'egd') {
    // ЭГДС (часть 53а-2) — круг поля зрения эндоскопа, тот же квадрат, что у срезов
    return (
      <View testID="result-egd" style={{ borderRadius: 6, overflow: 'hidden', alignSelf: 'center' }}>
        <EgdView width={Math.min(w, 360)} seed={image.seed} findings={image.findings} />
      </View>
    );
  }
  if (image.kind === 'spine') {
    // МРТ поясничного отдела (часть 58б) — продольный срез, тот же квадрат, что у срезов головы
    return (
      <View testID="result-mri-spine" style={{ borderRadius: 6, overflow: 'hidden', alignSelf: 'center' }}>
        <SpineSlice width={Math.min(w, 360)} seed={image.seed} findings={image.findings} />
      </View>
    );
  }
  if (image.kind === 'bone') {
    // кости (часть 32): две проекции на одной плёнке — во всю ширину, чтобы линия перелома была видна
    return (
      <View testID="result-xray-bone" style={{ borderRadius: 6, overflow: 'hidden' }}>
        <XrayBone width={w} seed={image.seed} findings={image} />
      </View>
    );
  }
  if (image.kind === 'xray') {
    return (
      <View testID="result-xray" style={{ borderRadius: 6, overflow: 'hidden' }}>
        <Xray width={w} seed={image.seed} findings={chestFindingsOf(image)} />
      </View>
    );
  }
  return <EcgCard width={w} findings={image.ecg} seed={image.seed} />;
}
