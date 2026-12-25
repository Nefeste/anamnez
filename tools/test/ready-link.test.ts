// Панель новых результатов. Одна и та же надпись не может открыть предыдущего пациента.
import { test, expect } from 'bun:test';
import { T } from '../../src/i18n';
import { createVisit } from '../../src/state/visit';
import { readyLinks } from '../../src/ui/case/ready';
import { alreadyVisible } from '../../src/ui/position';

test('после двух одновременных ответов у каждой строки свой результат. Старая строка и чужая тревога без перехода', () => {
  const v = createVisit(3705885060, { season: 'winter' });
  for (const e of ['sputum_afb', 'xray_chest', 'cbc']) v.act('exam.' + e);
  v.waitForResults();
  const xray = v.view();
  expect(readyLinks(xray)[0]?.exam).toBe('exam.xray_chest');
  v.waitForResults();
  const view = v.view();
  expect(view.meanwhile.length).toBe(2);
  const links = readyLinks(view);
  expect(links.map(g => g?.exam)).toEqual(['exam.sputum_afb', 'exam.cbc']);
  expect(links[0]?.key).not.toBe(links[1]?.key);
  const noisy = { ...view, meanwhile: ['срочно', ...view.meanwhile, ...xray.meanwhile] };
  expect(readyLinks(noisy)).toEqual([undefined, ...links, undefined]);
  const duplicate = { ...links[0]!, key: 'ещё одна строка' };
  expect(readyLinks({ ...view, groups: [duplicate, ...view.groups] })[0]).toBeUndefined();
  expect(readyLinks({ groups: [], meanwhile: view.meanwhile })).toEqual([undefined, undefined]);
}, 30000);

test('УЗИ пришло во время осмотра. В уведомлении доступен тот же снимок с результатом, чтение не двигает время', () => {
  const v = createVisit(3705885060, { season: 'winter' });
  v.act('exam.us_abdomen');
  v.act('exam.glucometer');
  v.waitForResults();
  const view = v.view();
  const result = readyLinks(view)[0]!;
  expect(result.exam).toBe('exam.us_abdomen');
  expect(result.image?.kind).toBe('us');
  expect(result.lines.length).toBeGreaterThan(0);
  expect(T.spikes.patient.ready(result.name)).toBe(view.meanwhile[0]);
  expect(v.view()).toBe(view);
}, 30000);

test('после размещения в окне уже читаемую строку не двигаем. Границы и скрытая строка', () => {
  expect(alreadyVisible(110, 100, 110, 100)).toBe(true);
  expect(alreadyVisible(100, 100, 122, 28)).toBe(true);
  expect(alreadyVisible(100, 100, 95, 60)).toBe(false);
  expect(alreadyVisible(100, 100, 160, 65)).toBe(false);
  expect(alreadyVisible(100, 100, 200, 60)).toBe(false);
  expect(alreadyVisible(100, 0, 100, 44)).toBe(false);
  expect(alreadyVisible(100, 110, 102, 410)).toBe(true);
  expect(alreadyVisible(100, 110, 190, 410)).toBe(false);
});

test('знак процента не отрывается от результата при переносе строки', () => {
  expect(T.choices.measurement('11,1 %')).toBe('11,1\u00a0%');
  expect(T.choices.measurement('Глюкоза 5,5 ммоль/л')).toBe('Глюкоза 5,5\u00a0ммоль/л');
});

test('две оговорки имеют разные источники и не сообщают скрытый диагноз', () => {
  const v = createVisit(3705885060, { season: 'winter' });
  for (const exam of ['ask_onset', 'ask_complaints', 'general_exam', 'ask_abdomen', 'abdomen_palpation',
    'us_abdomen', 'ask_general', 'glucometer']) v.act('exam.' + exam);
  v.waitForResults();
  v.act('exam.ask_urinary');
  v.act('exam.ask_back');
  const current = v.view();
  expect(current.clock).toBe('08:43');
  const back = current.groups[0];
  expect(back.paired?.[0].general.f).toBe('sym.back_pain');
  expect(back.paired?.[0].details[0].f).toBe('sym.flank_pain');
  expect(back.unclear).toContain('учитываются оба ответа');
  expect(back.conflict).toBeUndefined();
  const cough = current.groups.find(g => g.exam === 'exam.ask_complaints')!;
  expect(cough.conflict?.length).toBe(3);
  expect(cough.unclear).toContain('не учитываются');
  expect(cough.paired).toBeUndefined();
  expect(current.decision).toBeUndefined();
  expect(current.reviewHypothesis).toBeUndefined();
}, 30000);
