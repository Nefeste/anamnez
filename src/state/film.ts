// Для каждого учебного снимка проверено наличие ровно одной подписанной находки.
// Пациент и разметка — из настоящей игры. Черновики в учебнике и смены не затрагиваются.
import { fingerprint } from '@/engine/core/hash';
import { hits, inside } from '@/render/xray/marks';
import { abdomenGeometry } from '@/render/xray/abdomenGeometry';
import { abdomenFindingsOf, type ImageMark, type ResultImage } from './caseView';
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
  original[4],
  ['perforated_ulcer', 'abdomen', 17],
  original[3],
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

/** Это тот же фоновый полукруг, который нарисован на снимке.
 * Сопоставляем только видимую форму и место касания, без нового диагноза. */
export function backgroundArc(image: ResultImage, pin: Pin) {
  if (image.kind !== 'abdomen') return false;
  const { stomach } = abdomenGeometry(abdomenFindingsOf(image), image.seed);
  return inside([pin.x, pin.y], stomach.gas);
}

/** Подсказка после промаха зависит от самой разметки, а не стороны экрана. */
export function patchMiss(mark: ImageMark, p: Pin) {
  if (mark.f !== 'img.cxr_infiltrate' || mark.area.outlines.length !== 2) return;
  const bounds = mark.area.outlines.map(outline => ({
    left: Math.min(...outline.map(v => v[0])), right: Math.max(...outline.map(v => v[0])),
    top: Math.min(...outline.map(v => v[1])),
  })).sort((a, b) => a.left - b.left);
  if (bounds.every(rect => p.y < rect.top)) return 'above';
  return p.x > bounds[0].right && p.x < bounds[1].left ? 'between' : 'off';
}

export function onFilm(p: Pin) {
  return p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1;
}

// В части заданий на снимке уже стоит кольцо. Есть удачные и ошибочные
// отметки. Их оценивает обычная проверка, у предложенного места нет своего «ключа».
const proposals: Readonly<Partial<Record<number, Pin>>> = {
  2: { x: 0.26, y: 0.51 }, 3: { x: 0.30, y: 0.58 }, 5: { x: 0.64, y: 0.18 },
  7: { x: 0.65, y: 0.39 }, 8: { x: 0.83, y: 0.41 }, 10: { x: 0.47, y: 0.55 },
  12: { x: 0.53, y: 0.45 }, 15: { x: 0.42, y: 0.68 },
};

export const suggestedPin = (n: number, programme: Programme) =>
  programme === 'course' ? proposals[n % filmCount] : undefined;

/** До конца жеста точка видна, но в слот не пишется. Нажатие на проверку
 * подтверждает именно видимое место, даже пока ждём второго касания. */
export function activePin(pin?: Pin, aiming?: Pin) {
  return aiming ? (onFilm(aiming) ? aiming : undefined) : pin;
}

/** На экране вокруг изображения остаются поля. Касание поля не должно отнимать ход. */
export function checkFilm(m: ImageMark, p: Pin | undefined, aspect: number) {
  return p && onFilm(p) ? hits(m.area, [p.x, p.y], aspect) : undefined;
}
