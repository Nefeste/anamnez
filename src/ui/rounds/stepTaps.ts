// Две разные команды в одной точке (например, «Проверить» и «Дальше»).
// Считаем от физического касания, не от окончания отрисовки следующего экрана.
type Tap = { at: number; x: number; y: number };

export function stepTaps() {
  let previous: Tap | undefined;
  return ({ at, x, y }: Tap): boolean => {
    // Клавиатура и вызов действия без координат не являются двойным касанием.
    if (![at, x, y].every(Number.isFinite) || (x === 0 && y === 0)) {
      previous = undefined;
      return true;
    }
    const first = previous;
    previous = { at, x, y };
    // У двух соседних событий Chromium метки времени могут идти в обратном
    // порядке. Малый сдвиг часов не должен открывать кнопку следующего шага.
    if (!first || Math.abs(at - first.at) >= 360) return true;
    // Радиус в половину минимальной клавиши. Не гасим быстрый выбор соседнего ответа.
    return (x - first.x) ** 2 + (y - first.y) ** 2 > 24 ** 2;
  };
}
