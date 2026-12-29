// Фиксированные задания. При экспорте веб-стенда тени и зерно
// можно нарисовать до входа в игру, не занимая главный поток при касании.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { loadSkia, rasterize } from './headless';

await loadSkia();
const { filmTask, filmCount, filmAsset } = await import('../../src/state/film');
const { radiograph } = await import('../../src/ui/case/radiograph');
const seen = new Set<string>();
for (let i = 0; i < filmCount; i++) {
  const task = filmTask(i);
  assert(task && (task.image.kind === 'bone' || task.image.kind === 'xray' || task.image.kind === 'abdomen'));
  const key = filmAsset(task.image);
  assert(!seen.has(key));
  seen.add(key);
  const { record, aspect } = radiograph(task.image);
  const width = Math.round(1024 / Math.max(1, aspect));
  const height = Math.round(width * aspect);
  const picture = record(width);
  try {
    const { png, rgba } = await rasterize(picture, width, height);
    assert(png.length && rgba.length === width * height * 4);
    await Bun.write(join(import.meta.dir, '../../public', key), png);
    console.log(key, width, height, png.length);
  } finally {
    picture.dispose();
  }
}
