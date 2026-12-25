import { Canvas } from '@shopify/react-native-skia';
import type { ReactNode } from 'react';

// На телефоне сохраняем исходный холст Skia.
export function PortraitSurface({ children, size, still }: { children: ReactNode; size: number; still: boolean }) {
  return <Canvas style={{ width: size, height: size }} __destroyWebGLContextAfterRender={still}>{children}</Canvas>;
}
