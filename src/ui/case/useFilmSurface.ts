// У учебного снимка и ленты ЭКГ проверяем небольшой участок только при открытии и
// смене размера. Жесты, выбор ответа и показ контуров не запускают чтение.
import { rect, useCanvasRef } from '@shopify/react-native-skia';
import { useEffect } from 'react';
import { waitForPicture } from './filmLoad';

export interface FilmState { id: string; ready: boolean }

export function useFilmSurface(w: number, h: number, id?: string, done?: (state: FilmState) => void) {
  const ref = useCanvasRef();
  useEffect(() => {
    if (!id || !done) return;
    const read = async () => {
      const canvas = ref.current;
      if (!canvas) return false;
      const sized = await new Promise<boolean>(resolve => {
        canvas.measure((_x, _y, width, height) => resolve(width >= 8 && height >= 8));
      });
      if (!sized || ref.current !== canvas) return false;
      const picture = await canvas.makeImageSnapshotAsync(rect(Math.floor(w / 2) - 4, Math.floor(h / 2) - 4, 8, 8));
      if (!picture) return false;
      try {
        return !!picture.readPixels()?.some(n => n > 0);
      } finally {
        picture.dispose();
      }
    };
    return waitForPicture(read, ready => done({ id, ready }));
  }, [done, h, id, ref, w]);
  return ref;
}
