// Текст результата может прийти раньше изображения. Оставляем место под
// ленту сразу, показываем подписи отведений только вместе с кривой.
import { useState } from 'react';
import { View } from 'react-native';
import { T } from '@/i18n';
import { Ecg12, type EcgFindings } from '@/render/Ecg12';
import { ecgSheetLayout } from '@/render/ecg/sheet';
import { Button } from '@/ui/components';
import { Text } from '@/ui/text';
import { makeStyles, space } from '@/ui/theme';
import { type FilmState, useFilmSurface } from './useFilmSurface';

export function EcgCard({ width, seed, findings }: { width: number; seed: number; findings: EcgFindings }) {
  const styles = useStyles();
  const [attempt, retry] = useState(0);
  const [status, report] = useState<FilmState>();
  const id = JSON.stringify([seed, findings, width, attempt]);
  const { height } = ecgSheetLayout(width);
  const ref = useFilmSurface(width, height, id, report);
  const ready = status?.id === id ? status.ready : undefined;
  return (
    <View testID="result-ecg" style={styles.container}>
      <Ecg12 key={id} canvasRef={ref} showLabels={ready === true} width={width} findings={findings} seed={seed} />
      {ready !== true && (
        <View testID="ecg-cover" style={styles.cover}>
          <Text testID="ecg-status" style={styles.label} accessibilityLiveRegion="polite">
            {ready === false ? T.choices.ecgFailed : T.choices.ecgLoading}
          </Text>
          {ready === false && <Button testID="ecg-retry" title={T.choices.ecgRetry} kind="plain" onPress={() => retry(i => i + 1)} />}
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
