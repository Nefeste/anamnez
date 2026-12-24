// Для неподвижного учебного снимка в браузере не нужен новый контекст
// WebGL со своей компиляцией шейдеров на каждый холст. Рисуем тот же
// SkPicture на поверхности в памяти, переносим на один холст под SVG.
import { Skia, type SkPicture } from '@shopify/react-native-skia';
import { useEffect, useRef } from 'react';
import type { FilmState } from './useFilmSurface';

function visible(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  return ctx.getImageData(Math.floor(width / 2) - 4, Math.floor(height / 2) - 4, 8, 8).data.some(x => x > 0);
}

// Если локальной копии нет, отрисовываем исходную запись теми же командами.
function develop(view: HTMLCanvasElement, picture: SkPicture, w: number, h: number) {
  const { width, height } = view;
  const ctx = view.getContext('2d');
  if (!ctx) return false;
  const surface = Skia.Surface.Make(width, height);
  if (!surface) return false;
  try {
    const canvas = surface.getCanvas();
    canvas.scale(width / w, height / h);
    canvas.drawPicture(picture);
    surface.flush();
    const snapshot = surface.makeImageSnapshot();
    try {
      const data = snapshot.readPixels();
      const image = ctx.createImageData(width, height);
      if (!data || data.length !== image.data.length || data.BYTES_PER_ELEMENT !== 1) return false;
      image.data.set(data);
      ctx.putImageData(image, 0, 0);
      return visible(ctx);
    } finally {
      snapshot.dispose();
    }
  } finally {
    surface.dispose();
  }
}

/** Только ветка WebFilm. Смена масштаба, точки или подсказки не меняет снимок. */
export function FilmCanvas({ w, h, density, picture, id, asset, onPaint }: {
  asset?: string;
  w: number; h: number; density: number; picture: SkPicture;
  id?: string; onPaint?: (s: FilmState) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = Math.max(8, Math.round(w * density));
  const height = Math.max(8, Math.round(h * density));
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    let handle = 0;
    let disposed = false;
    const present = (image?: HTMLImageElement) => {
      if (disposed) return;
      let ready = false;
      try {
        if (image && Math.abs(image.naturalHeight - image.naturalWidth * h / w) <= 1) {
          const ctx = node.getContext('2d');
          if (ctx) {
            ctx.drawImage(image, 0, 0, width, height);
            ready = visible(ctx);
          }
        }
        if (!ready) ready = develop(node, picture, w, h);
      } catch { /* игроку будет предложен повтор */ }
      handle = requestAnimationFrame(() => {
        if (id && !disposed && ref.current === node) onPaint?.({ id, ready });
      });
    };
    const image = new Image();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (ok: boolean) => {
      if (disposed || timer === undefined) return;
      clearTimeout(timer);
      timer = undefined;
      present(ok ? image : undefined);
    };
    if (asset) {
      // Только собственный файл экспорта. В веб-режиме без подготовленных
      // снимков или при ошибке загрузки не оставляем игрока без задания.
      timer = setTimeout(() => settle(false), 2200);
      image.onload = () => settle(true);
      image.onerror = () => settle(false);
      image.src = '/' + asset;
    } else {
      handle = requestAnimationFrame(() => present());
    }
    return () => {
      disposed = true;
      image.onload = image.onerror = null;
      clearTimeout(timer);
      cancelAnimationFrame(handle);
    };
  }, [w, h, width, height, picture, id, onPaint, asset]);
  return <canvas ref={ref} width={width} height={height} style={{ position: 'absolute', left: 0, top: 0, width: w, height: h }} />;
}
