import { expect, test } from 'bun:test';
import { checkFilm, filmCount, filmTask, onFilm } from '../../src/state/film';
import { studyVisit } from '../../src/state/study';

test('весь набор снимков имеет разметку из игры и расшифровку. У открытого учебного случая не меняются пациент и шаг', () => {
  const saved = studyVisit.view();
  for (let i = 0; i < filmCount; i++) {
    const g = filmTask(i)!;
    expect(g.result).toBeTruthy();
    const [x, y] = g.mark.area.outlines[0][0];
    expect(checkFilm(g.mark, { x, y }, 1)).toBe(true);
    expect(checkFilm(g.mark, { x: 0, y: 0 }, 1)).toBe(false);
    expect(checkFilm(g.mark, undefined, 1)).toBeUndefined();
    expect(checkFilm(g.mark, { x: -0.02, y }, 1)).toBeUndefined();
  }
  expect(filmTask(filmCount)).toEqual(filmTask(0));
  expect(studyVisit.view()).toBe(saved);
}, 60000);

test('касание ровно у края, за ним и до измерения поля', () => {
  expect(onFilm({ x: 0, y: 1 })).toBe(true);
  expect(onFilm({ x: 1, y: 1.01 })).toBe(false);
  expect(onFilm({ x: NaN, y: 0 })).toBe(false);
});
