// Для каждого учебного снимка проверено наличие ровно одной подписанной находки.
// Пациент и разметка — из настоящей игры. Черновики в учебнике и смены не затрагиваются.
import { fingerprint } from '@/engine/core/hash';
import { hits } from '@/render/xray/marks';
import type { ImageMark } from './caseView';
import { practiceImage } from './study';

const films: [string, string, number][] = [
  ['clavicle_fracture', 'clavicle', 17],
  ['pneumonia_cap', 'chest', 17],
  ['distal_radius_fracture', 'wrist', 20],
  ['ankle_fracture', 'ankle', 19],
  ['traumatic_pneumothorax', 'chest', 17],
  ['patella_fracture', 'knee', 18],
  ['rib_fracture', 'ribs', 17],
  ['femoral_neck_fracture', 'hip', 18],
  ['mt5_fracture', 'foot', 17],
];
export const filmCount = films.length;

/** Имя зависит от самих входов рисунка. Ответы, разметку и номер попытки не включаем. */
export function filmAsset(image: NonNullable<ReturnType<typeof practiceImage>>['image']) {
  return `briefing/v1-${fingerprint(image)}.png`;
}

export function filmTask(number: number) {
  const [id, exam, seed] = films[number % filmCount];
  const g = practiceImage('cond.' + id, seed, 'exam.xray_' + exam);
  if (!g || g.marks.length !== 1) return;
  const mark = g.marks[0];
  return { image: g.image, mark, title: g.title, result: g.lines.find(x => x.f === mark.f)?.text };
}

export type Pin = { x: number; y: number };

export function onFilm(p: Pin) {
  return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
}

/** На экране вокруг изображения остаются поля. Касание поля не должно отнимать ход. */
export function checkFilm(m: ImageMark, p: Pin | undefined, aspect: number) {
  return p && onFilm(p) ? hits(m.area, [p.x, p.y], aspect) : undefined;
}
