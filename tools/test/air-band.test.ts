import { expect, test } from 'bun:test';
import { collapsedLung, filmSide, fluidTop, hemithorax, XRAY_ASPECT, type XrayFindings } from '../../src/render/xray/chestGeometry';
import { abdomenMarks, chestMarks, hits, inside } from '../../src/render/xray/marks';
import { abdomenGeometry, loopGas, loopLevels, ABDOMEN_ASPECT } from '../../src/render/xray/abdomenGeometry';
import { checkFilm, filmTask, filmCount, filmAsset } from '../../src/state/film';

test('пятая летучка. Светлая область в прежнем контуре исключена даже с допуском пальца', () => {
  const task = filmTask(4)!;
  expect(task.mark.label).toBe('Воздух');
  const point = (x: number, y: number) => checkFilm(task.mark, { x, y }, XRAY_ASPECT);
  expect(point(0.32162, 0.21922)).toBe(true);
  expect(point(0.41742, 0.52252)).toBe(false);
  expect(point(0.348, 0.478)).toBe(false);
  expect(point(0.71141, 0.52853)).toBe(false);
  expect(point(-0.02, 0.53)).toBeUndefined();
});

test('границы отвечают заливке с обеих сторон, при разной величине и горизонтальном уровне', () => {
  for (const side of ['right', 'left'] as const) for (const hyperinflation of [true, false]) {
    for (const size of ['large', 'small'] as const) for (const tension of [true, false]) {
      for (const fluid of ['none', 'normal', 'massive']) {
        const f: XrayFindings = {
          hyperinflation, pneumothorax: { side, size, tension },
          ...(fluid !== 'none' ? { effusion: { side, air: true as const, massive: fluid === 'massive' } } : {}),
        };
        const inner = collapsedLung(f)!;
        const outer = hemithorax(filmSide(side), f);
        const top = fluidTop(f)?.[0][1] ?? 1;
        const band = chestMarks(f, 17).air!;
        expect(band).toBeDefined();
        let disagreement = 0, targets = 0;
        for (let i = 0; i < 50; i++) for (let j = 0; j < 60; j++) {
          const p: [number,number] = [(i + 0.38) / 50, (j + 0.37) / 60];
          const painted = p[1] < top && inside(p, outer) && !inside(p, inner);
          if (painted) targets++;
          if (painted !== hits(band, p, XRAY_ASPECT, 0)) disagreement++;
        }
        expect(targets).toBeGreaterThan(0);
        expect({side, hyperinflation, size, tension, fluid, disagreement})
          .toEqual({side, hyperinflation, size, tension, fluid, disagreement: 0});
      }
    }
  }
}, 30000);

test('из старых девяти снимков ни один не пропал. В новом круге меняются области поиска', () => {
  const ids = Array.from({length:filmCount}, (_, i) => filmTask(i)!);
  expect(ids.length).toBe(16);
  expect(new Set(ids.map(t => t.mark.label)).size).toBeGreaterThanOrEqual(9);
  const urls = new Set(ids.map(t => filmAsset(t.image)));
  for (let i = 0; i < 9; i++) expect(urls.has(filmAsset(filmTask(i,'classic')!.image))).toBe(true);
  expect(filmTask(3,'classic')!.image.kind).toBe('bone');
  expect(filmTask(3)!.image.kind).toBe('abdomen');
  expect(filmTask(9,'classic')).toEqual(filmTask(0,'classic'));
}, 30000);

test('обводка живота повторяет каждую дугу и линию уровня, а не один большой овал', () => {
  const f = { levels: 0.8, freeGas: 0.6 };
  const g = abdomenGeometry(f, 2769076425);
  const boxes = abdomenMarks(f, 2769076425);
  expect(boxes.freeGas?.outlines).toEqual([g.crescent!]);
  expect(boxes.levels?.outlines).toEqual(g.loops.map(l => loopGas(l)));
  for (const loop of g.loops) for (const [y, a, b] of loopLevels(loop)) {
    expect(hits(boxes.levels!, [(a + b) / 2, y], ABDOMEN_ASPECT)).toBe(true);
  }
  expect(hits(boxes.levels!, [0.5, 0.71], ABDOMEN_ASPECT, 0)).toBe(false);
});

test('заливка жидкости обрезана по лёгкому. Сверяем обе стороны, высоты, горизонтальный уровень и эмфизему', () => {
  for (const side of ['left', 'right'] as const) for (const hyperinflation of [true, false]) {
    for (const massive of [true, false]) for (const air of [true, false]) {
      const f: XrayFindings = { hyperinflation, effusion: { side, massive, ...(air ? { air: true } : {}) } };
      const edge = hemithorax(filmSide(side), f);
      const top = fluidTop(f)!;
      const fill = [...top, [top[top.length-1][0], 1] as const, [top[0][0], 1] as const].map(([x,y]):[number,number] => [x,y]);
      const region = chestMarks(f,17).fluid;
      expect({side, massive, hyperinflation, air, found: !!region}).toEqual({side, massive, hyperinflation, air, found:true});
      let included = 0, wrong = 0;
      for (let i=0; i<64; i++) for (let j=0; j<80; j++) {
        const pt: [number,number] = [(i+.47)/64, (j+.39)/80];
        const painted = inside(pt, edge) && inside(pt, fill);
        if (painted) included++;
        if (hits(region!, pt, XRAY_ASPECT, 0) !== painted) wrong++;
      }
      expect(included).toBeGreaterThan(0);
      expect({ side, massive, hyperinflation, air, wrong }).toEqual({ side, massive, hyperinflation, air, wrong: 0 });
    }
  }
}, 30000);

test('десятый снимок. Верх полосы засчитан, нижнее поле вне лёгкого не засчитывается', () => {
  const mark = filmTask(9)!.mark;
  const touch = (x: number, y: number) => checkFilm(mark, {
    x: .5 + (x - 180) / (333 / XRAY_ASPECT), y: (y - 177) / 333,
  }, XRAY_ASPECT);
  expect(touch(274,385)).toBe(true);
  expect(touch(240,422)).toBe(false);
  expect(touch(181,429)).toBe(false);
  expect(touch(266,350)).toBe(false);
});
