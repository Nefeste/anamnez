// Порог того же измерения — подробность. Скрывать можно только отрицание,
// если рядом уже показано само значение. Важные положительные отметки остаются.
import { db } from '@/content';
import type { Line } from '@/state/caseView';

export function splitReadings(lines: readonly Line[]) {
  const values = new Set(lines.map(l => l.f));
  const main: Line[] = [], more: Line[] = [];
  for (const line of lines) {
    const parent = db.findings[line.f]?.value?.of;
    if (!line.shown && parent && values.has(parent)) more.push(line);
    else main.push(line);
  }
  return { main, more };
}
