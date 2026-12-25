// У учебного снимка и ленты ЭКГ проверяем небольшой участок только при открытии и
// смене размера. Жесты, выбор ответа и показ контуров не запускают чтение.
import { rect, type SkImage, useCanvasRef } from '@shopify/react-native-skia';
import { useEffect } from 'react';
import { waitForPicture } from './filmLoad';

export interface FilmState { id: string; ready: boolean }

export function useFilmSurface(w: number, h: number, id?: string, done?: (state: FilmState) => void,
  keep?: (id: string, image: SkImage) => void) {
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
      // Для повторного открытия ЭКГ сохраняем тот же проверенный рисунок.
      // У больших снимков по-прежнему запрашиваем только центральные 8 × 8.
      const crop = rect(Math.floor(w / 2) - 4, Math.floor(h / 2) - 4, 8, 8);
      const picture = await canvas.makeImageSnapshotAsync(keep ? undefined : crop);
      if (!picture) return false;
      try {
        if (ref.current !== canvas) return false;
        if (!keep) return !!picture.readPixels()?.some(n => n > 0);
        const info = picture.getImageInfo();
        const x = Math.floor(info.width / 2) - 4;
        const y = Math.floor(info.height / 2) - 4;
        const area = picture.readPixels(x, y, { ...info, width: 8, height: 8 });
        if (!area?.some(n => n > 0)) return false;
        try {
          keep(id, picture);
        } catch {
          // Даже если устройству не удалось сохранить копию, холст уже читаем.
        }
        return true;
      } finally {
        picture.dispose();
      }
    };
    return waitForPicture(read, ready => done({ id, ready }));
  }, [done, h, id, keep, ref, w]);
  return ref;
}
