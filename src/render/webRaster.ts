import { Skia, type SkImage, type SkPicture } from '@shopify/react-native-skia';

export function visible(ctx: CanvasRenderingContext2D) {
  const { width, height } = ctx.canvas;
  return ctx.getImageData(Math.floor(width / 2) - 4, Math.floor(height / 2) - 4, 8, 8).data.some(x => x > 0);
}

// Неподвижный рисунок можно вывести без нового контекста WebGL.
// Копию получаем только с проверенной непустой поверхности.
export function develop(view: HTMLCanvasElement, picture: SkPicture, w: number, h: number, keep?: (image: SkImage) => void) {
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
      if (!visible(ctx)) return false;
      try {
        keep?.(snapshot);
      } catch {
        // Исходный холст можно читать и без копии.
      }
      return true;
    } finally {
      snapshot.dispose();
    }
  } finally {
    surface.dispose();
  }
}
