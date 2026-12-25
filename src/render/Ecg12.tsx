// Лист ЭКГ в двенадцати отведениях (spec 2026-10-chapter-3, часть 36): рисунок — одна запись в
// SkPicture (src/render/ecg/sheet.ts), подписи отведений — текстом поверх. `still` — как у рентгена
// (Xray.tsx): в списках холст отдаёт WebGL после рисунка.
import { Canvas, type CanvasRef, Picture } from '@shopify/react-native-skia';
import { type Ref, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { type EcgFindings, synthEcg12 } from './ecg/model';
import { ecgSheetLayout, INK, recordEcgSheet } from './ecg/sheet';

export type { EcgFindings };

export function useEcgPicture(width: number, findings: EcgFindings, seed: number) {
  return useMemo(
    () => recordEcgSheet(width, synthEcg12(findings, seed, 10)),
    // находки сравниваются по значению: новый объект с теми же полями не перерисовывает лист
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [width, seed, findings.rhythm, findings.rate, findings.stemi, findings.stDepression, findings.tInversion, findings.qWaves, findings.lvh, findings.bundle, findings.pericarditis, findings.lowVoltage, findings.rvStrain, findings.escape, findings.longQt],
  );
}

export function Ecg12({ width, findings, seed = 1, still = false, canvasRef, showLabels = true }: {
  width: number; findings: EcgFindings; seed?: number; still?: boolean;
  canvasRef?: Ref<CanvasRef>; showLabels?: boolean;
}) {
  const layout = useMemo(() => ecgSheetLayout(width), [width]);
  const picture = useEcgPicture(width, findings, seed);
  return (
    <View style={{ width, height: layout.height }}>
      <Canvas ref={canvasRef} style={{ width, height: layout.height }} __destroyWebGLContextAfterRender={still}>
        <Picture picture={picture} />
      </Canvas>
      {showLabels && <EcgLabels width={width} />}
    </View>
  );
}

export function EcgLabels({ width }: { width: number }) {
  const layout = ecgSheetLayout(width);
  const size = Math.max(9, Math.round(layout.mm * 3));
  return layout.labels.map(l => (
    <Text key={`${l.lead}${l.strip ? '-strip' : ''}`} allowFontScaling={false} style={[styles.label, { left: l.x, top: l.y, fontSize: size, lineHeight: size * 1.15 }]}>
      {l.lead}
    </Text>
  ));
}

const styles = StyleSheet.create({
  label: { position: 'absolute', color: INK, fontWeight: '600' },
});
