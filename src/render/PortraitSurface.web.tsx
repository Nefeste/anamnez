// Шесть портретов рядом не должны ждать шести контекстов WebGL.
// Записываем те же фигуры Skia и переносим их на маленький растровый холст.
import { Canvas, drawAsPicture, Group } from '@shopify/react-native-skia';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { ActivityIndicator, PixelRatio, View } from 'react-native';
import { develop } from './webRaster';

export function PortraitSurface({ children, size, still }: { children: ReactNode; size: number; still: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'fallback'>('loading');
  const pixels = Math.max(8, Math.round(size * PixelRatio.get()));
  useLayoutEffect(() => {
    let active = true;
    const node = ref.current;
    if (!node) return;
    const paint = async () => {
      const picture = await drawAsPicture(<Group>{children}</Group>);
      try {
        if (active && ref.current === node) setState(develop(node, picture, size, size) ? 'ready' : 'fallback');
      } finally {
        picture.dispose();
      }
    };
    paint().catch(() => { if (active) setState('fallback'); });
    return () => { active = false; };
  }, [children, pixels, size]);
  if (state === 'fallback') {
    return <Canvas style={{ width: size, height: size }} __destroyWebGLContextAfterRender={still}>{children}</Canvas>;
  }
  return (
    <View testID="portrait-face" style={{ width: size, height: size }}>
      <canvas ref={ref} width={pixels} height={pixels} style={{ width: size, height: size, display: 'block' }} />
      {state === 'loading' && (
        <View testID="portrait-progress" style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
          <ActivityIndicator size="small" />
        </View>
      )}
    </View>
  );
}
