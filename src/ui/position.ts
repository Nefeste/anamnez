/** Карточку в пределах окна можно читать без прокрутки. У длинной карточки
 * достаточно, чтобы целиком было видно начало. Дробные границы округляет экран. */
export function alreadyVisible(offset: number, viewport: number, y: number, height: number) {
  if (viewport <= 0 || height <= 0) return false;
  const needed = height <= viewport ? height : Math.min(viewport, 96);
  return y >= offset - 1 && y + needed <= offset + viewport + 1;
}

export interface RowBounds { y: number; height: number }

/** Соседние штампы можно показать вместе. Далёкая первая строка не
 * должна уводить от видимой последней. Если ничего не видно, вернуть
 * последний доступный штамп. Весь список открывается у кнопки ожидания. */
export function rowsToShow(rows: readonly RowBounds[], offset: number, viewport: number) {
  if (!rows.length || viewport <= 0) return;
  const top = Math.min(...rows.map(row => row.y));
  const height = Math.max(...rows.map(row => row.y + row.height)) - top;
  if (height <= viewport) {
    return alreadyVisible(offset, viewport, top, height) ? undefined : { y: top, height };
  }
  if (rows.some(row => alreadyVisible(offset, viewport, row.y, row.height))) return;
  return rows[rows.length - 1];
}

/** При уменьшении окна под новое ожидание возвращаем конец беседы в самый низ.
 * Если игрок листал к прежнему вопросу, сохраняем это конкретное место. */
export function atEndOfPane(y: number, viewport: number, content: number) {
  return content > 0 && viewport > 0 && y >= 0 && y + viewport >= content - 1;
}
