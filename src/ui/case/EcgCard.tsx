// Текст результата может прийти раньше изображения. Показываем подписи
// отведений только вместе с кривой. При открытии уже проверенной ленты
// из уведомления можно обойтись без второго холста.
import type { SkImage } from '@shopify/react-native-skia';
import { useState } from 'react';
import { Image, PixelRatio, Platform, View } from 'react-native';
import { T } from '@/i18n';
import { Ecg12, EcgLabels, type EcgFindings, useEcgPicture } from '@/render/Ecg12';
import { ecgSheetLayout } from '@/render/ecg/sheet';
import { Button } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';
import { FilmCanvas } from './FilmCanvas';
import { tapeKey, tapeMemory } from './tapeMemory';
import { type FilmState, useFilmSurface } from './useFilmSurface';

type Tape = { width: number; seed: number; findings: EcgFindings };
const recent = tapeMemory();
const remember = (id: string, picture: SkImage) => recent.save(id, picture.encodeToBase64());

export function EcgCard(props: Tape) {
  const styles = useStyles();
  const id = tapeKey(props.seed, props.findings, props.width, PixelRatio.get());
  return (
    <View testID="result-ecg" style={styles.container}>
      <TapeView key={id} id={id} {...props} />
    </View>
  );
}

function TapeView({ id, ...props }: Tape & { id: string }) {
  const [uri, setUri] = useState(() => recent.read(id));
  const [loaded, setLoaded] = useState(false);
  const [attempt, retry] = useState(0);
  if (!uri) return <LiveTape key={attempt} id={id} {...props} retry={() => retry(i => i + 1)} />;
  const { width } = props;
  const { height } = ecgSheetLayout(width);
  return (
    <View style={{ width, height }}>
      <Image testID="ecg-copy" source={{ uri }} style={{ width, height }} resizeMode="stretch" fadeDuration={0}
        onLoad={() => setLoaded(true)} onError={() => {
          recent.forget(id);
          setUri(undefined);
        }} />
      {loaded && <EcgLabels width={width} />}
    </View>
  );
}

function WebTape({ id, width, seed, findings, report, ready }: Tape & {
  id: string; report: (state: FilmState) => void; ready: boolean;
}) {
  const picture = useEcgPicture(width, findings, seed);
  const { height } = ecgSheetLayout(width);
  return (
    <View style={{ width, height }}>
      <FilmCanvas w={width} h={height} density={PixelRatio.get()} picture={picture} id={id} onPaint={report} keep={remember} />
      {ready && <EcgLabels width={width} />}
    </View>
  );
}

function LiveTape({ id, width, seed, findings, retry }: Tape & { id: string; retry: () => void }) {
  const styles = useStyles();
  const [status, report] = useState<FilmState>();
  const { height } = ecgSheetLayout(width);
  const web = Platform.OS === 'web';
  const ref = useFilmSurface(width, height, web ? undefined : id, report, remember);
  const ready = status?.ready;
  return (
    <View>
      {web ? <WebTape width={width} seed={seed} findings={findings} id={id} report={report} ready={ready === true} />
        : <Ecg12 canvasRef={ref} showLabels={ready === true} width={width} findings={findings} seed={seed} />}
      {ready !== true && (
        <View testID="ecg-cover" style={styles.cover}>
          <Text testID="ecg-status" style={styles.label} accessibilityLiveRegion="polite">
            {ready === false ? T.choices.ecgFailed : T.choices.ecgLoading}
          </Text>
          {ready === false && <Button testID="ecg-retry" title={T.choices.ecgRetry} kind="plain" onPress={retry} />}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles(t => ({
  container: { borderRadius: 6, overflow: 'hidden', alignSelf: 'center' },
  cover: { position: 'absolute', left: 0, top: 0, right: 0, bottom: 0, padding: space.m, gap: space.m, backgroundColor: t.colors.card },
  label: { fontSize: 16, lineHeight: 22, fontWeight: '700', color: t.colors.accent },
}));
