/** Карточку в пределах окна можно читать без прокрутки. У длинной карточки
 * достаточно, чтобы целиком было видно начало. Дробные границы округляет экран. */
export function alreadyVisible(offset: number, viewport: number, y: number, height: number) {
  if (viewport <= 0 || height <= 0) return false;
  const needed = height <= viewport ? height : Math.min(viewport, 96);
  return y >= offset - 1 && y + needed <= offset + viewport + 1;
}

/** При уменьшении окна под новое ожидание возвращаем конец беседы в самый низ.
 * Если игрок листал к прежнему вопросу, сохраняем это конкретное место. */
export function atEndOfPane(y: number, viewport: number, content: number) {
  return content > 0 && viewport > 0 && y >= 0 && y + viewport >= content - 1;
}
