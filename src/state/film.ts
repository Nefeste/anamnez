// Для каждого учебного снимка проверено наличие ровно одной подписанной находки.
// Пациент и разметка — из настоящей игры. Черновики в учебнике и смены не затрагиваются.
import { fingerprint } from '@/engine/core/hash';
import { hits } from '@/render/xray/marks';
import type { ImageMark } from './caseView';
import { practiceImage } from './study';
import type { Programme } from './lab';

type Film = [string, string, number];
const original: Film[] = [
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
// Изображение зависит только от заданного учебного случая. Первые три
// знакомят с меткой и масштабом, затем чередуем области и типы рисунков.
const films: Film[] = [
  original[0], original[1], original[2],
  ['adhesive_sbo', 'abdomen', 17],
  original[4], original[3],
  ['perforated_ulcer', 'abdomen', 17],
  ['adhf', 'chest', 19],
  original[5],
  ['traumatic_hemothorax', 'chest', 20],
  original[6],
  ['pericarditis', 'chest', 19],
  original[7],
  ['pulmonary_tb', 'chest', 17],
  original[8],
  ['adhf', 'chest', 18],
];
export const filmCount = films.length;

/** Имя зависит от самих входов рисунка. Ответы, разметку и номер попытки не включаем. */
export function filmAsset(image: NonNullable<ReturnType<typeof practiceImage>>['image']) {
  return `briefing/v1-${fingerprint(image)}.png`;
}

export function filmTask(number: number, programme: Programme = 'course') {
  const deck = programme === 'classic' ? original : films;
  const [id, exam, seed] = deck[number % deck.length];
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
