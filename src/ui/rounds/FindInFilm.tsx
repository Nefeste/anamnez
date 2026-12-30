import { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform, useWindowDimensions, View } from 'react-native';
import { play } from '@/audio/sounds';
import { T } from '@/i18n';
import type { Programme } from '@/state/lab';
import type { PictureStep } from '@/state/briefing';
import { useSettings } from '@/state/settings';
import { activePin, backgroundArc, checkFilm, filmAsset, filmTask, onFilm, patchMiss, suggestedPin } from '@/state/film';
import type { FilmState } from '@/ui/case/useFilmSurface';
import { useLessMotion } from '@/ui/motion';
import { Text } from '@/ui/text';
import { ZoomPicture } from '@/ui/case/ImageViewer';
import { viewerOf } from '@/ui/case/ResultPicture';
import { Button, H, P, Screen, type ScreenScroll } from '@/ui/components';
import { playResult } from './Resolution';
import { RoundButton } from './RoundButton';
import { makeStyles, space, useTheme } from '@/ui/theme';

const t = T.briefing.image;

export function FindInFilm({ number, programme, next, nextLabel, step, update }: {
  programme: Programme;
  number: number; next: (hit: boolean | undefined, mastered?: boolean) => void; nextLabel: string;
  step: PictureStep; update: (value: PictureStep) => void;
}) {
  const styles = useStyles();
  const pane = useRef<ScreenScroll>(null);
  const { height, fontScale } = useWindowDimensions();
  const hintHeight = Math.ceil(2 * 21 * fontScale * useSettings().textScale);
  const [width, setWidth] = useState(0);
  const [titleHeight, setTitleHeight] = useState(0);
  const { pin, answer, first } = step;
  const [observed, painted] = useState<FilmState>();
  const [attempt, setAttempt] = useState(0);
  const reduced = useLessMotion();
  const theme = useTheme();
  const h = Math.min(520, Math.max(220, Math.floor(height * 0.45)));
  const loadId = `${number}:${width}:${h}:${attempt}`;
  const ready = observed?.id === loadId && observed.ready;
  const failed = observed?.id === loadId && !observed.ready;
  const [outside, setOutside] = useState(false);
  const [aiming, setAiming] = useState<{ x: number; y: number }>();
  const shot = useMemo(() => filmTask(number, programme), [number, programme]);
  const picture = useMemo(() => shot && viewerOf(shot.image), [shot]);
  const advance = <RoundButton testID="film-next" title={nextLabel} disabled={!!picture && !ready} onPress={() => next(first ?? undefined, answer === 'hit')} />;
  if (!shot || !picture) return <Screen footer={advance}><P>{t.unavailable}</P></Screen>;

  const place = (x: number, y: number) => {
    const p = { x, y };
    if (answer || !ready) return;
    setOutside(!onFilm(p));
    if (!onFilm(p)) return;
    play('tap');
    update({ ...step, pin: p });
  };
  const proposal = !answer && first === undefined ? suggestedPin(number, programme) : undefined;
  const marked = pin ?? proposal;
  const current = activePin(marked, aiming);
  const suggested = !!proposal && !pin && !aiming;
  const reveal = (skip: boolean) => {
    const hit = skip ? undefined : checkFilm(shot.mark, current, picture.aspect);
    if (!ready || answer || (skip ? !!aiming : hit === undefined)) return;
    setAiming(undefined);
    pane.current?.center(0, 0);
    playResult(hit);
    update({
      pin: skip ? undefined : current,
      answer: hit === undefined ? 'shown' : hit ? 'hit' : 'miss',
      first: first === undefined ? hit ?? null : first,
    });
    setOutside(false);
  };
  const reset = () => {
    pane.current?.center(0, 0);
    update({ first });
  };
  // На Android временное кольцо уже рисуется в рабочем потоке холста.
  const shownPin = !answer && aiming && Platform.OS !== 'web' ? undefined : current;
  const background = answer === 'miss' && pin && backgroundArc(shot.image, pin);
  const misplaced = answer === 'miss' && pin ? patchMiss(shot.mark, pin) : undefined;
  const outcome = misplaced ? t.patches[misplaced] : background ? (shot.mark.f === 'img.xr_bowel_levels' ? t.loopMiss : t.gasMiss) :
    answer === 'miss' && shot.mark.f === 'img.cxr_hemothorax' ? t.fluid :
    answer === 'miss' && t.cues[shot.mark.f] ? t.cues[shot.mark.f] : pin ? t.compare : t.outline;
  const controls = answer ? (
    <>
      {answer !== 'hit' && <RoundButton testID="film-retry" title={t.reset} disabled={!ready} kind="plain" onPress={reset} />}
      {advance}
    </>
  ) : (
    <>
      <RoundButton testID="film-show" title={t.show} disabled={!ready || !!aiming} kind="plain" onPress={() => reveal(true)} />
      <RoundButton testID="film-check" title={suggested ? t.keep : t.check} disabled={!ready || !current} onPress={() => reveal(false)} />
    </>
  );
  return (
    <Screen footer={controls} scrollRef={pane}>
      {/* До и после проверки снимок привязан к одному месту даже при длинном названии. */}
      <View style={{ minHeight: titleHeight }} onLayout={e => {
        if (!answer && e.nativeEvent.layout.height > titleHeight) setTitleHeight(e.nativeEvent.layout.height);
      }}>
        <H>{answer ? t[answer] : proposal ? t.verify(shot.mark.label) : t.prompt(shot.mark.label)}</H>
      </View>
      {/* Резерв под две строки сохраняет координаты снимка после касания полей. */}
      <View style={{ minHeight: hintHeight }}>
        <P muted testID="film-hint">{failed ? t.waitAgain : !ready ? t.wait : answer ? outcome : aiming && current ? t.adjust : outside ? t.margin
          : suggested ? (t.verifyCues[shot.mark.f] ?? t.confirm) : current ? t.adjust : (t.cues[shot.mark.f] ?? t.how)}</P>
      </View>
      <View testID="film-field" style={[styles.window, { height: h }]} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && (
          <View testID={ready ? 'film-ready' : 'film-preparing'} pointerEvents={ready ? 'auto' : 'none'}>
            <ZoomPicture key={loadId} asset={Platform.OS === 'web' ? filmAsset(shot.image) : undefined} loadId={loadId} onPaint={painted} fit={!!answer} w={width} h={h} picture={picture}
              marks={answer ? [shot.mark] : []} pin={shownPin}
              onTap={answer || !ready ? undefined : place} onAiming={answer || !ready ? undefined : setAiming} />
          </View>
        )}
        {!ready && (
          <View testID={failed ? 'film-failed' : 'film-loading'} accessibilityLiveRegion="polite" style={styles.cover}>
            {!failed && !reduced && <ActivityIndicator size="large" color={theme.colors.accent} />}
            <Text style={styles.status}>{failed ? t.failed : t.preparing}</Text>
            {failed && <Button testID="film-reload" title={t.retry} onPress={() => setAttempt(attempt + 1)} />}
          </View>
        )}
      </View>
      {answer && shot.result && <P testID="film-details">{shot.result}</P>}
      {!answer && first !== undefined && <P>{T.briefing.training}</P>}
      <P muted>{shot.title}</P>
      {picture.sideMark && <P muted>{T.spikes.patient.viewer.side}</P>}
    </Screen>
  );
}

const useStyles = makeStyles(t => ({
  cover: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, alignItems: 'center', justifyContent: 'center',
    backgroundColor: t.colors.card, padding: space.l, gap: space.m, borderWidth: 1, borderColor: t.colors.edge, borderRadius: space.s },
  status: { color: t.colors.ink, fontFamily: t.fonts.title, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  window: { backgroundColor: t.colors.film, borderRadius: space.s, overflow: 'hidden' },
}));
