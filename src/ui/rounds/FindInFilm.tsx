import { useMemo, useRef, useState } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import { play } from '@/audio/sounds';
import { T } from '@/i18n';
import type { PictureStep } from '@/state/briefing';
import { checkFilm, filmTask, onFilm } from '@/state/film';
import { ZoomPicture } from '@/ui/case/ImageViewer';
import { viewerOf } from '@/ui/case/ResultPicture';
import { H, P, Screen, type ScreenScroll } from '@/ui/components';
import { RoundButton } from './RoundButton';
import { makeStyles, space } from '@/ui/theme';

const t = T.briefing.image;

export function FindInFilm({ number, next, nextLabel, step, update }: {
  number: number; next: (hit: boolean | undefined, mastered?: boolean) => void; nextLabel: string;
  step: PictureStep; update: (value: PictureStep) => void;
}) {
  const styles = useStyles();
  const pane = useRef<ScreenScroll>(null);
  const { height } = useWindowDimensions();
  const [width, setWidth] = useState(0);
  const { pin, answer, first } = step;
  const [outside, setOutside] = useState(false);
  const [aiming, setAiming] = useState<{ x: number; y: number }>();
  const shot = useMemo(() => filmTask(number), [number]);
  const picture = useMemo(() => shot && viewerOf(shot.image), [shot]);
  const advance = <RoundButton testID="film-next" title={nextLabel} onPress={() => next(first ?? undefined, answer === 'hit')} />;
  if (!shot || !picture) return <Screen footer={advance}><P>{t.unavailable}</P></Screen>;

  const h = Math.min(520, Math.max(220, Math.floor(height * 0.45)));
  const place = (x: number, y: number) => {
    const p = { x, y };
    if (answer) return;
    setOutside(!onFilm(p));
    if (!onFilm(p)) return;
    play('tap');
    update({ ...step, pin: p });
  };
  const reveal = (skip: boolean) => {
    const hit = skip ? undefined : checkFilm(shot.mark, pin, picture.aspect);
    if (aiming || (!skip && hit === undefined)) return;
    pane.current?.center(0, 0);
    play(skip ? 'page' : 'stamp');
    update({
      pin: skip ? undefined : pin,
      answer: hit === undefined ? 'shown' : hit ? 'hit' : 'miss',
      first: first === undefined ? hit ?? null : first,
    });
    setOutside(false);
  };
  const reset = () => {
    pane.current?.center(0, 0);
    update({ first });
  };
  const hovering = Platform.OS === 'web' && aiming && onFilm(aiming) ? aiming : undefined;
  const controls = answer ? (
    <>
      {answer !== 'hit' && <RoundButton testID="film-retry" title={t.reset} kind="plain" onPress={reset} />}
      {advance}
    </>
  ) : (
    <>
      <RoundButton testID="film-show" title={t.show} disabled={!!aiming} kind="plain" onPress={() => reveal(true)} />
      <RoundButton testID="film-check" title={t.check} disabled={!!aiming || !pin} onPress={() => reveal(false)} />
    </>
  );
  return (
    <Screen footer={controls} scrollRef={pane}>
      <H>{answer ? t[answer] : t.prompt(shot.mark.label)}</H>
      <P muted testID="film-hint">{answer ? shot.result : outside ? t.margin : pin ? t.adjust : t.how}</P>
      <View testID="film-field" style={[styles.window, { height: h }]} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
        {width > 0 && (
          <ZoomPicture key={number} fit={!!answer} w={width} h={h} picture={picture} marks={answer ? [shot.mark] : []}
            pin={aiming && !answer ? hovering : pin} onTap={answer ? undefined : place} onAiming={answer ? undefined : setAiming} />
        )}
      </View>
      {answer && pin && <P>{t.compare}</P>}
      {!answer && first !== undefined && <P>{T.briefing.training}</P>}
      <P muted>{shot.title}</P>
      {picture.sideMark && <P muted>{T.spikes.patient.viewer.side}</P>}
    </Screen>
  );
}

const useStyles = makeStyles(t => ({
  window: { backgroundColor: t.colors.film, borderRadius: space.s, overflow: 'hidden' },
}));
