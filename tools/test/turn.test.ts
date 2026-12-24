import { expect, test } from 'bun:test';
import { turningPoint } from '../../src/ui/case/turn';

const at = (chosen: number, truth = chosen) => ({ label: 'step', chosen, truth });
test('приём только по жалобам и ровная шкала не выдают выдуманный перелом', () => {
  expect(turningPoint([])).toBeUndefined();
  expect(turningPoint([at(1)])).toBeUndefined();
  expect(turningPoint([at(2, 0), at(2, 0)])).toBeUndefined();
});
test('наибольший сдвиг между соседними шагами, при равенстве берём первый и выбор игрока', () => {
  expect(turningPoint([at(2), at(4), at(1), at(4)])).toEqual({ label: 'step', index: 2, before: 4, after: 1, column: 'chosen' });
  expect(turningPoint([at(5, 1), at(4, 2), at(3, 7)])).toMatchObject({ index: 2, column: 'truth', before: 2, after: 7 });
});
