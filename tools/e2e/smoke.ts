// npm run e2e — сценарий Playwright по веб-сборке (06-testing.md §4): все пять прототипов
// этапа 1 и смена этапа 2. Сначала `npm run export:web`. Снимки экранов — в tools/e2e/out/.
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { presetHospital } from '../../src/engine/hospital/build';
import { clinicLayout } from '../../src/engine/hospital/clinic';
import { slotKey } from '../../src/engine/hospital/requirements';
import { presetStaff } from '../../src/engine/hospital/staff';
import { generatePatient } from '../../src/engine/med/generate';
import { apply, newCampaign, newSandbox, newScenario, newShift, newSingle } from '../../src/engine/shift/engine';
import { bayVitals, needsOf, valueKey } from '../../src/engine/shift/measures';
import { DAY, SHIFT_END, SHIFT_SCHEMA_VERSION } from '../../src/engine/shift/types';
import { makeCaseView } from '../../src/state/caseView';
import { placeOf } from '../../src/ui/case/places';
import { sectionOf } from '../../src/ui/case/sections';
import { buildDb } from '../content/load';
import { envelope, pneumoniaCase } from '../store/states';

const ROOT = join(import.meta.dir, '../..');
const DIST = join(ROOT, 'dist-web');
const OUT = join(import.meta.dir, 'out');
const golden = JSON.parse(readFileSync(join(ROOT, 'tools/test/fixtures/golden.json'), 'utf8'));
/** План амбулатории — тот же, что рисует карта смены: куда касаться. */
const CLINIC = clinicLayout(buildDb().db);
/** Участок песочницы — в клетках: куда касаться на экране стройки. */
const sandboxPlot = buildDb().db.economy.sandbox.plot;
/** Обследования базы — в каком разделе бланка направления строка. */
const EXAMS = buildDb().db.exams;
mkdirSync(OUT, { recursive: true });

const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf' };
const server = Bun.serve({
  hostname: '127.0.0.1',
  port: 0,
  async fetch(req) {
    const path = decodeURIComponent(new URL(req.url).pathname);
    const wanted = join(DIST, path === '/' ? 'index.html' : path);
    const name = (await Bun.file(wanted).exists()) ? wanted : join(DIST, 'index.html'); // одностраничное приложение
    return new Response(Bun.file(name), { headers: { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream' } });
  },
});
const base = `http://127.0.0.1:${server.port}`;

const failures: string[] = [];
const check = (ok: boolean, what: string) => {
  console.log(`${ok ? 'да ' : 'НЕТ'} ${what}`);
  if (!ok) failures.push(what);
};
const text = async (page: Page, id: string) => (await page.getByTestId(id).innerText()).trim();
/** Только видимое: в веб-стеке предыдущий экран может остаться в DOM (статья поверх статьи). */
const visible = (page: Page, id: string) => page.locator(`[data-testid="${id}"]:visible`);
const visibleText = async (page: Page, id: string) => (await visible(page, id).first().innerText()).trim();

/** Буква и название стоят на одной кнопке. В тексте страницы рядом могла оказаться буква другой оценки. */
async function checkGrade(page: Page, key: 'setting' | 'defensibility', name: string, expected: string[], scene: string) {
  const cell = visible(page, 'grade-' + key);
  const shown = (await cell.innerText()).trim().replace(/\s+/g, ' ');
  const label = await cell.getAttribute('aria-label');
  const grade = shown.charAt(0);
  check(expected.includes(grade) && shown.includes(name) && label === `${name} · ${grade}`,
    `${scene}: ${name}, ждём ${expected.join(' или ')}, на кнопке «${shown}», для диктора «${label}»`);
}
/**
 * Очистить поле ввода. `fill('')` выделяет текст и стирает его нажатием Delete — на машине сборки стирание до поля
 * доходило не всегда: в сборках тегов v0.6.0, v0.6.4 и v0.6.6 поиск в листе назначений остался «тромбол», строки
 * амоксициллина не было, касание ждало 30 с. Повтор `fill('')`, пока поле не пусто (с v0.6.1), не помог: на снимке v0.6.6
 * в поле снова «тромбол». Поэтому без клавиш — как в тестах React: значение — через сеттер прототипа и событие `input`; а
 * пусто ли поле, решает игра — `ready`, например полный лист назначений снова на месте. Вернёт, очистилось ли.
 */
async function clearField(page: Page, id: string, ready: () => Promise<boolean>): Promise<boolean> {
  const field = page.getByTestId(id);
  for (let i = 0; i < 5; i++) {
    if ((await field.inputValue()) === '' && (await ready())) return true;
    await field.evaluate((el: HTMLInputElement) => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await page.waitForTimeout(200);
  }
  return false;
}
/**
 * Что не помещается в окно (NFR-ACC-1): видимое правее окна, кроме горизонтальной прокрутки и холстов, — экран, уехавший
 * вбок в веб-стеке, не в счёт; и страница выше окна — тогда нижние вкладки уходят за край.
 */
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const scrollsX = (e: Element) => {
      for (let x = e.parentElement; x; x = x.parentElement) {
        const s = getComputedStyle(x);
        if ((s.overflowX === 'auto' || s.overflowX === 'scroll') && x.scrollWidth > x.clientWidth + 1) return true;
      }
      return false;
    };
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll('body *'))) {
      const e = el as HTMLElement;
      const b = e.getBoundingClientRect();
      if (b.width === 0 || b.height === 0 || b.left >= innerWidth || b.right <= 0 || e.closest('canvas')) continue;
      const s = getComputedStyle(e);
      if (s.visibility === 'hidden' || Number(s.opacity) < 0.01) continue;
      if (b.right > innerWidth + 1 && !scrollsX(e)) out.push(e.dataset.testid ?? (e.innerText ?? '').trim().slice(0, 30));
    }
    const height = document.scrollingElement?.scrollHeight ?? 0;
    if (height > innerHeight + 1) out.push(`страница выше окна: ${height} из ${innerHeight}`);
    return out;
  });
}
/**
 * Вкладка карты пациента (0.6.0, spec 2026-10-patient-card): у каждой — свой лист; «Известно», «Похоже на» и гипотезы —
 * на «Карте». Приём закончен или его ведёт нанятый врач — вкладок нет, касаться нечего.
 */
async function tab(page: Page, key: 'card' | 'ask' | 'examine' | 'order'): Promise<void> {
  const it = visible(page, `tab-${key}`);
  if ((await it.count()) > 0 && (await it.first().getAttribute('aria-selected')) !== 'true') {
    await it.first().click();
    await appeared(page);
  }
}
/** «Карта» из двух частей (0.6.5, вопрос 46): «Результаты» — журнал, «Гипотезы» — «Похоже на», ряд и правила. */
async function part(page: Page, key: 'results' | 'board'): Promise<void> {
  await tab(page, 'card');
  const it = visible(page, `part-${key}`);
  if ((await it.count()) > 0 && (await it.first().getAttribute('aria-selected')) !== 'true') {
    await it.first().click();
    await appeared(page);
  }
}
/**
 * Reanimated на вебе прячет появляющееся (`entering`: группы «Известно» в карте) до начала анимации — кадр-два после
 * касания: текст, прочитанный раньше, без них (падение сборки v0.6.15). Ждём, пока среди видимого не останется
 * спрятанного с текстом; не дождались за 5 с — читаем как есть, проверка скажет.
 */
async function appeared(page: Page): Promise<void> {
  await page.waitForFunction(() => ![...document.querySelectorAll<HTMLElement>('[style*="visibility"]')]
    .some(e => e.style.visibility === 'hidden' && e.offsetParent !== null && (e.textContent ?? '').trim() !== ''), undefined, { timeout: 5_000 })
    .catch(() => undefined);
}
/** Всё, что видно в карте пациента: журнал и доска гипотез с правилами; после — снова журнал. */
async function cardText(page: Page): Promise<string> {
  await part(page, 'results');
  await appeared(page);
  const results = await page.locator('body').innerText();
  await part(page, 'board');
  await appeared(page);
  const board = await page.locator('body').innerText();
  await part(page, 'results');
  return `${results}\n${board}`;
}
/**
 * Осмотры — на фигуре человека (0.6.0, вопрос 44): «Осмотреть», место на теле или полка — откроется панель места.
 * Открытое место не трогаем: касание закрыло бы его.
 */
async function openPlace(page: Page, exam: string): Promise<void> {
  await tab(page, 'examine');
  const point = visible(page, `body-${placeOf(exam)}`).first();
  if ((await point.getAttribute('aria-expanded')) !== 'true') await point.click();
}
async function examine(page: Page, exam: string): Promise<void> {
  await openPlace(page, exam);
  await visible(page, `exam-${exam}`).first().click();
}
/**
 * Бланк направления (0.6.0, вопрос 45): «Назначить», строка обследования — в своём разделе, разделы свёрнуты; `order`
 * отмечает галочками и «Отправить» назначает разом.
 */
async function showOrder(page: Page, exam: string): Promise<void> {
  await tab(page, 'order');
  if ((await visible(page, `exam-${exam}`).count()) > 0) return;
  const section = visible(page, `order-sec-${sectionOf(EXAMS[exam])}`).first();
  if ((await section.getAttribute('aria-expanded')) !== 'true') await section.click();
}
async function mark(page: Page, exam: string): Promise<void> {
  await showOrder(page, exam);
  await visible(page, `exam-${exam}`).first().click();
}
async function order(page: Page, ...exams: string[]): Promise<void> {
  for (const exam of exams) await mark(page, exam);
  await visible(page, 'order-send').first().click();
}

/**
 * «×4», если кнопкам скорости не мешает лист поверх экрана (подсказка наставника, лист передачи):
 * он приходит сам, с автопаузой, и закрывает их своим фоном — его закрывает тот, кто его ждёт. Лист
 * мог открыться и между проверкой и нажатием (так упал сценарий сборки тега v0.3.4: 30 с на «×4»
 * под подсказкой) — нажатие ждёт не дольше 2 с.
 */
async function fastClock(page: Page): Promise<void> {
  if ((await page.locator('[data-testid$="-sheet"]').count()) > 0) return;
  await page.getByTestId('tab-x4').click({ timeout: 2_000 }).catch(() => undefined);
}

/**
 * Часы смены на ×4, пока не выполнится условие; автопаузу («срочный», «результаты») снимаем — но не ту, что встала из-за
 * того, чего ждём: условие могло выполниться между двумя проверками, и снятая пауза отдала бы часам лишнюю минуту (так
 * упал сценарий тега v0.5.13: скорую с инсультом позвали на минуту позже, и КТ опоздала).
 */
async function runClockUntil(page: Page, done: () => Promise<boolean>, ms = 60_000): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await done()) return true;
    if ((await page.getByTestId('shift-pause-reason').count()) > 0) {
      if (await done()) return true;
      await fastClock(page);
    }
    await page.waitForTimeout(250);
  }
  return false;
}

/**
 * «Пропустить» до первого в очереди. Часы идут с открытия смены: пациент может встать в очередь
 * раньше нажатия, и кнопка на том же месте станет «Пригласить» — нажатие позвало бы его (так упал
 * прогон 0.2.4 в песочнице). На паузе очередь сама не меняется, «Пропустить» снова пускает часы.
 * Вернёт, пришлось ли пропускать.
 */
async function skipToFirst(page: Page): Promise<boolean> {
  await page.getByTestId('tab-pause').click();
  const skip = (await page.getByTestId('shift-call').count()) === 0;
  if (skip) await page.getByTestId('shift-skip').click();
  await page.getByTestId('shift-call').waitFor({ timeout: 5_000 });
  return skip;
}

/**
 * Сохранение смены в конце дня 1 — из движка, как его записала бы игра: двое приняты утром,
 * остальные к 15:00 приняты или ушли. Чтение его — сценарий сохранения (spec first-shift).
 */
function endOfDaySave(): string {
  const { db } = buildDb();
  const s = newShift(db, { seed: 42, season: 'winter' });
  const see = () => {
    apply(db, s, { kind: 'call', id: s.queue[0] });
    apply(db, s, { kind: 'exam', exam: 'exam.ask_complaints' });
    apply(db, s, { kind: 'diagnose', id: 'cond.arvi' });
    apply(db, s, { kind: 'toggleTreatment', id: 'tx.rest_fluids' });
    apply(db, s, { kind: 'finish' });
  };
  apply(db, s, { kind: 'advance', seconds: 3600 });
  for (let i = 0; i < 2 && s.queue.length > 0; i++) see();
  apply(db, s, { kind: 'advance', seconds: 6 * 3600 });
  while (s.queue.length > 0) see();
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s });
}

/** «Смена» в амбулатории посёлка в конце дня: все приняты — «Закрыть день». Записана «позже всех» — её берёт «Продолжить». */
function singleEndOfDaySave(): string {
  const { db } = buildDb();
  const s = newSingle(db, { seed: 44, season: 'winter', difficulty: 'student', venue: 'preset.village' });
  const see = () => {
    apply(db, s, { kind: 'call', id: s.queue[0] });
    apply(db, s, { kind: 'exam', exam: 'exam.ask_complaints' });
    apply(db, s, { kind: 'diagnose', id: 'cond.arvi' });
    apply(db, s, { kind: 'finish' });
  };
  apply(db, s, { kind: 'advance', seconds: 3600 });
  for (let i = 0; i < 2 && s.queue.length > 0; i++) see();
  apply(db, s, { kind: 'advance', seconds: 6 * 3600 });
  while (s.queue.length > 0) see();
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: '9999-12-31T00:00:00.000Z', data: s });
}

/** Песочница с готовой амбулаторией в конце дня 1: все приняты — «Закрыть день». */
function sandboxEndOfDaySave(): string {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 43, season: 'winter', difficulty: 'doctor', start: 'clinic', budget: db.economy.sandbox.budgets.normal });
  apply(db, s, { kind: 'nextDay' });
  const see = () => {
    apply(db, s, { kind: 'call', id: s.queue[0] });
    apply(db, s, { kind: 'exam', exam: 'exam.ask_complaints' });
    apply(db, s, { kind: 'diagnose', id: 'cond.arvi' });
    apply(db, s, { kind: 'toggleTreatment', id: 'tx.rest_fluids' });
    apply(db, s, { kind: 'finish' });
  };
  apply(db, s, { kind: 'advance', seconds: 3600 });
  for (let i = 0; i < 2 && s.queue.length > 0; i++) see();
  apply(db, s, { kind: 'advance', seconds: 6 * 3600 });
  while (s.queue.length > 0) see();
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s });
}

/**
 * Песочница (FR-EQ-3, spec 2026-10-walk-breakdowns): день 1, с утра сломан рентген; первый пришедший — в очереди.
 */
function brokenSave(): { save: string; id: string; xray: string } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 43, season: 'winter', difficulty: 'doctor', start: 'clinic', budget: db.economy.sandbox.budgets.normal });
  apply(db, s, { kind: 'nextDay' });
  const xray = s.hospital!.rooms.find(r => r.type === 'room.xray')!.id;
  s.broken = [slotKey(xray, 0)];
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id: s.queue[0], xray };
}

/**
 * Песочница с нанятым терапевтом (spec 2026-09-hired-doctors), день 1 открыт: справа от
 * амбулатории — коридор, ординаторская и второй кабинет.
 */
function hiredDayOne() {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 43, season: 'winter', difficulty: 'doctor', start: 'clinic', budget: db.economy.sandbox.budgets.normal });
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.staff', size: 'S', x: 30, y: 0, rot: 0 } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.office', size: 'M', x: 30, y: 10, rot: 2 } });
  apply(db, s, { kind: 'buildEnd' });
  const office = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
  const therapist = s.candidates!.find(c => c.role === 'role.therapist')!;
  apply(db, s, { kind: 'hire', id: therapist.id });
  apply(db, s, { kind: 'assign', id: therapist.id, room: office });
  apply(db, s, { kind: 'nextDay' });
  return { db, s };
}

/**
 * Посреди дня 1 (часть 19): вы свободны, терапевт ведёт приём — уже есть результаты, и ещё
 * 10 минут он будет у врача (проверено на копии дня), чтобы часы до паузы в сценарии не успели.
 */
function hiredMidDaySave(): { save: string; id: string } {
  const { db, s } = hiredDayOne();
  const stays = (id: string) => {
    const copy = structuredClone(s);
    for (let i = 0; i < 10; i++) apply(db, copy, { kind: 'advance', seconds: 60 });
    return copy.patients[id].status === 'inRoom' && copy.patients[id].by === s.patients[id].by;
  };
  const busy = () => Object.values(s.patients).find(p => p.by !== undefined && p.status === 'inRoom' && p.results.length > 1 && stays(p.id));
  for (let i = 0; i < 9 * 60 && !busy(); i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const p = busy()!;
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id: p.id };
}

/**
 * Песочница с нанятым терапевтом в конце дня 1: врач принял своих, вы — остальных.
 */
function hiredEndOfDaySave(): string {
  const { db, s } = hiredDayOne();
  const see = () => {
    apply(db, s, { kind: 'call', id: s.queue[0] });
    apply(db, s, { kind: 'exam', exam: 'exam.ask_complaints' });
    apply(db, s, { kind: 'diagnose', id: 'cond.arvi' });
    apply(db, s, { kind: 'finish' });
  };
  const busy = () => Object.values(s.patients).some(p => p.by !== undefined && (p.status === 'inRoom' || p.status === 'waiting' || p.status === 'away'));
  for (let i = 0; i < 9 * 60; i++) {
    apply(db, s, { kind: 'advance', seconds: 60 });
    if (s.queue.length > 0 && s.queue.length % 3 === 0) see();
  }
  while (s.queue.length > 0) see();
  for (let i = 0; i < 600 && busy(); i++) apply(db, s, { kind: 'advance', seconds: 60 });
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s });
}

/**
 * Песочница с палатой на четыре койки (spec 2026-09-chapter-2, часть 26), день 2 после
 * рабочих часов: вчера одного положили в палату, сегодня следующий — у вас в кабинете,
 * диагноз поставлен; день можно закрыть.
 */
function wardSave(): { save: string; admitted: string; next: string } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 21, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.ward', size: 'M', x: 29, y: 0, rot: 0 } });
  apply(db, s, { kind: 'buildEnd' });
  const ward = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
  apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: ward });
  // диагноз — настоящий, лечение — типичное из записи
  const see = () => {
    for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
    const id = s.queue[0];
    const truth = s.patients[id].patient.truth.conditions[0].id;
    apply(db, s, { kind: 'call', id });
    apply(db, s, { kind: 'exam', exam: 'exam.vitals' });
    apply(db, s, { kind: 'diagnose', id: truth });
    const typical = db.conditions[truth].treatment;
    for (const tx of typical?.plan ?? typical?.firstLine ?? []) apply(db, s, { kind: 'toggleTreatment', id: tx });
    return id;
  };
  apply(db, s, { kind: 'nextDay' });
  const admitted = see();
  apply(db, s, { kind: 'setting', setting: 'admit' });
  apply(db, s, { kind: 'finish' });
  apply(db, s, { kind: 'closeDay' });
  apply(db, s, { kind: 'nextDay' });
  const next = see();
  while (s.t < (s.day - 1) * DAY + SHIFT_END) apply(db, s, { kind: 'advance', seconds: 10 * 60 });
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), admitted, next };
}

/**
 * Песочница со смотровой приёмного (spec 2026-09-chapter-2, часть 27), день 1 после рабочих
 * часов: скорая привозила пациентов, никого не отсортировали — ждут в смотровой и у входа.
 */
function ambulanceSave(): { save: string; id: string; dx: string; scale: string; flag?: string; cars: number } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 21, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.emergency', size: 'M', x: 29, y: 1, rot: 0 } });
  apply(db, s, { kind: 'buildEnd' });
  const er = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
  apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: er });
  apply(db, s, { kind: 'nextDay' });
  while (s.t < (s.day - 1) * DAY + SHIFT_END) apply(db, s, { kind: 'advance', seconds: 10 * 60 });
  const cars = Object.values(s.patients).filter(p => p.kind === 'ambulance').sort((a, b) => a.arriveT - b.arriveT);
  const p = cars[0];
  const flag = p.scale!.flag ? db.findings[p.scale!.flag].name.ru : undefined;
  return {
    save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id: p.id, dx: p.patient.truth.conditions[0].id, scale: p.scale!.triage,
    ...(flag ? { flag } : {}), cars: cars.length,
  };
}

/**
 * Первые меры у скорой (spec 2026-10-first-measures, часть 95): смотровая приёмного; привезли с низкой сатурацией —
 * кислород ему нужен сразу. Он лежит в смотровой, ещё не отсортирован; часы стоят на минуте, когда его положили.
 */
function measuresSave(): { save: string; id: string; spo2: number; scale: string; dx: string } {
  const { db } = buildDb();
  for (let seed = 21; seed < 221; seed++) {
    const s = newSandbox(db, { seed, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
    const cells: [number, number][] = [];
    for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
    apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
    apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.emergency', size: 'M', x: 29, y: 1, rot: 0 } });
    apply(db, s, { kind: 'buildEnd' });
    const er = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
    apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: er });
    apply(db, s, { kind: 'nextDay' });
    for (let i = 0; i < 6 * 60; i++) {
      const p = Object.values(s.patients).find(q => q.kind === 'ambulance' && q.bayT !== undefined && !q.sorted && !q.closed && needsOf(db, q).some(m => m.id === 'measure.oxygen'));
      if (p) {
        const spo2 = Math.round(bayVitals(db, s, p).values[valueKey(db, 'vital.spo2_low')]);
        return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id: p.id, spo2, scale: p.scale!.triage, dx: p.patient.truth.conditions[0].id };
      }
      apply(db, s, { kind: 'advance', seconds: 60 });
    }
  }
  throw new Error('e2e: не нашли привезённого с низкой сатурацией');
}

/**
 * Смотровая приёмного с монитором с дефибриллятором (spec 2026-10-chapter-3, часть 37): скорая
 * привезла давящую боль в груди — он лежит в смотровой, ещё не отсортирован; прочих привезённых
 * до него врач перевёл, чтобы места не были заняты. Часы стоят сразу после его приезда — под
 * конец рабочих часов: после приёма до «Закрыть день» на ×4 — секунды.
 */
function bedsideSave(swap?: (db: ReturnType<typeof buildDb>['db']) => ReturnType<typeof generatePatient>): { save: string; id: string; dx: string; scale: string } {
  const { db } = buildDb();
  for (let seed = 21; seed < 221; seed++) {
    const s = newSandbox(db, { seed, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
    const cells: [number, number][] = [];
    for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
    apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
    apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.emergency', size: 'M', x: 29, y: 1, rot: 0 } });
    const er = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
    apply(db, s, { kind: 'build', cmd: { kind: 'buy', room: er, equipment: 'eq.monitor_defib' } });
    apply(db, s, { kind: 'buildEnd' });
    apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: er });
    apply(db, s, { kind: 'nextDay' });
    const late = (s.day - 1) * DAY + SHIFT_END - 90 * 60;
    for (let i = 0; i < 6 * 60; i++) {
      const waiting = Object.values(s.patients).filter(p => p.kind === 'ambulance' && p.status === 'waiting' && !p.sorted && p.scale);
      const p = waiting.find(q => q.bay && q.patient.complaints.includes('sym.chest_pain_pressing'));
      if (p && p.arriveT < late) break; // привезли с утра — день дожидать долго: следующее зерно
      if (p && !s.current) {
        // инфаркт с подъёмом ST вместо того, кого привезли (часть 39б): исход перевода по часам
        if (swap) p.patient = swap(db);
        return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id: p.id, dx: p.patient.truth.conditions[0].id, scale: p.scale!.triage };
      }
      const other = waiting.find(q => !q.patient.complaints.includes('sym.chest_pain_pressing'));
      if (other && !s.current) {
        apply(db, s, { kind: 'sort', id: other.id, triage: other.scale!.triage });
        apply(db, s, { kind: 'call', id: other.id });
        apply(db, s, { kind: 'diagnose', id: other.patient.truth.conditions[0].id });
        apply(db, s, { kind: 'setting', setting: 'ambulance' });
        apply(db, s, { kind: 'finish' });
        continue;
      }
      apply(db, s, { kind: 'advance', seconds: 60 });
    }
  }
  throw new Error('e2e: за 200 зёрен никого с болью в груди в смотровую не привезли');
}

/**
 * Песочница с палатой и операционной (spec 2026-09-chapter-2, часть 28): стол, наркозный
 * аппарат, бригада из кандидатов; день 1 после рабочих часов — у вас в кабинете пациент с
 * аппендицитом, диагноз поставлен.
 */
function surgerySave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 21, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.ward', size: 'M', x: 29, y: 0, rot: 0 } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.or', size: 'M', x: 29, y: 10, rot: 2 } });
  const ward = s.hospital!.rooms.find(r => r.type === 'room.ward')!.id;
  const or = s.hospital!.rooms.find(r => r.type === 'room.or')!.id;
  for (const equipment of ['eq.or_table', 'eq.anesthesia']) apply(db, s, { kind: 'build', cmd: { kind: 'buy', room: or, equipment } });
  apply(db, s, { kind: 'buildEnd' });
  apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: ward });
  for (const role of ['role.surgeon', 'role.anesthetist', 'role.or_nurse']) {
    const c = s.candidates!.find(x => x.role === role)!;
    apply(db, s, { kind: 'hire', id: c.id });
    apply(db, s, { kind: 'assign', id: c.id, room: or });
  }
  apply(db, s, { kind: 'nextDay' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue[0];
  // пришёл с аппендицитом: болезнь пациента — из генератора, как в тестах движка
  s.patients[id].patient = generatePatient(db, 4242, { department: 'dept.therapy', season: 'winter', primary: 'cond.appendicitis', params: {} });
  apply(db, s, { kind: 'call', id });
  apply(db, s, { kind: 'exam', exam: 'exam.vitals' });
  apply(db, s, { kind: 'diagnose', id: 'cond.appendicitis' });
  while (s.t < (s.day - 1) * DAY + SHIFT_END) apply(db, s, { kind: 'advance', seconds: 10 * 60 });
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
}

/**
 * Песочница с палатой интенсивной терапии на две койки (spec 2026-10-chapter-3, часть 38а): два
 * монитора с дефибриллятором, медсестра ЭКГ — в ПИТ, анестезиолог-реаниматолог — из кандидатов;
 * день 1 — у вас в кабинете пациент с анафилактическим шоком, диагноз и эпинефрин назначены.
 */
function icuSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 21, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.icu', size: 'S', x: 29, y: 0, rot: 0 } });
  const icu = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
  for (let i = 0; i < 2; i++) apply(db, s, { kind: 'build', cmd: { kind: 'buy', room: icu, equipment: 'eq.monitor_defib' } });
  apply(db, s, { kind: 'buildEnd' });
  apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: icu });
  const c = s.candidates!.find(x => x.role === 'role.anesthetist')!;
  apply(db, s, { kind: 'hire', id: c.id });
  apply(db, s, { kind: 'assign', id: c.id, room: icu });
  apply(db, s, { kind: 'nextDay' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue[0];
  s.patients[id].patient = generatePatient(db, 4747, { department: 'dept.therapy', season: 'winter', primary: 'cond.anaphylaxis', params: {} });
  apply(db, s, { kind: 'call', id });
  apply(db, s, { kind: 'exam', exam: 'exam.vitals' });
  apply(db, s, { kind: 'diagnose', id: 'cond.anaphylaxis' });
  // кислород через маску — всем с анафилактическим шоком (часть 38б, 263_2, рек. 22)
  for (const tx of ['tx.epinephrine_im', 'tx.iv_fluids', 'tx.steroid_iv', 'tx.oxygen_mask']) apply(db, s, { kind: 'toggleTreatment', id: tx });
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
}

/**
 * Песочница с кабинетом УЗИ (spec 2026-09-chapter-2, часть 29): УЗ-аппарат, врач УЗД из
 * кандидатов; день 1 — у вас в кабинете пациент с аппендицитом, УЗИ сделано и описано
 * («Студент»: обследования не ошибаются — отросток виден).
 */
function usSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 23, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.ultrasound', size: 'S', x: 29, y: 0, rot: 0 } });
  const us = s.hospital!.rooms.find(r => r.type === 'room.ultrasound')!.id;
  apply(db, s, { kind: 'build', cmd: { kind: 'buy', room: us, equipment: 'eq.us_basic' } });
  apply(db, s, { kind: 'buildEnd' });
  const c = s.candidates!.find(x => x.role === 'role.sonographer')!;
  apply(db, s, { kind: 'hire', id: c.id });
  apply(db, s, { kind: 'assign', id: c.id, room: us });
  apply(db, s, { kind: 'nextDay' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue[0];
  s.patients[id].patient = generatePatient(db, 4343, { department: 'dept.therapy', season: 'winter', primary: 'cond.appendicitis', params: {} });
  apply(db, s, { kind: 'call', id });
  apply(db, s, { kind: 'exam', exam: 'exam.vitals' });
  apply(db, s, { kind: 'exam', exam: 'exam.us_abdomen' });
  // с 0.5.12 — сначала пока вернётся из кабинета УЗИ, затем описание
  for (let i = 0; i < 20 && s.patients[id].pending.length > 0; i++) apply(db, s, { kind: 'waitResults' });
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
}

/**
 * Песочница со смотровой приёмного и кабинетом УЗИ (spec 2026-09-chapter-2, часть 30): больница
 * принимает и хирургию; день 1 — у вас в кабинете больной острым холециститом, УЗИ сделано и
 * описано («Студент»: обследования не ошибаются — камни и толстая стенка видны).
 */
function gallSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 25, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.emergency', size: 'M', x: 29, y: 1, rot: 0 } });
  const er = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.ultrasound', size: 'S', x: 29, y: 10, rot: 2 } });
  const us = s.hospital!.rooms.find(r => r.type === 'room.ultrasound')!.id;
  apply(db, s, { kind: 'build', cmd: { kind: 'buy', room: us, equipment: 'eq.us_basic' } });
  apply(db, s, { kind: 'buildEnd' });
  apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: er });
  const c = s.candidates!.find(x => x.role === 'role.sonographer')!;
  apply(db, s, { kind: 'hire', id: c.id });
  apply(db, s, { kind: 'assign', id: c.id, room: us });
  apply(db, s, { kind: 'nextDay' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue[0];
  if (!s.patients[id].departments?.includes('dept.surgery')) throw new Error('gallSave: смотровая приёмного не работает — хирургию не принимают');
  s.patients[id].patient = generatePatient(db, 4545, { department: 'dept.therapy', departments: s.patients[id].departments, season: 'winter', primary: 'cond.cholecystitis', params: {} });
  apply(db, s, { kind: 'call', id });
  apply(db, s, { kind: 'exam', exam: 'exam.vitals' });
  apply(db, s, { kind: 'exam', exam: 'exam.us_abdomen' });
  // привезла скорая — ожидание кончается с её приездом (часть 37): ждать снова, пока не придёт УЗИ
  for (let i = 0; i < 20 && s.patients[id].pending.length > 0; i++) apply(db, s, { kind: 'waitResults' });
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
}

/**
 * Песочница со смотровой приёмного и кабинетом КТ (spec 2026-10-chapter-3, часть 40): больница
 * принимает и травму; томограф на 16 срезов, рентгенолаборант и рентгенолог из кандидатов; день 1 —
 * у вас в кабинете сотрясение с рвотой, КТ по правилу показана; расспрос, осмотр и КТ сделаны, КТ
 * описана («Студент»: обследования не ошибаются).
 */
function ctSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 25, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
  // томограф дороже «щедрого» бюджета
  s.economy!.cash = 6_000_000;
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.emergency', size: 'M', x: 29, y: 1, rot: 0 } });
  const er = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
  apply(db, s, { kind: 'build', cmd: { kind: 'room', type: 'room.ct', size: 'M', x: 29, y: 10, rot: 2 } });
  const ct = s.hospital!.rooms.find(r => r.type === 'room.ct')!.id;
  apply(db, s, { kind: 'build', cmd: { kind: 'buy', room: ct, equipment: 'eq.ct_16' } });
  apply(db, s, { kind: 'buildEnd' });
  apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: er });
  for (const role of ['role.radiographer', 'role.radiologist']) {
    const c = s.candidates!.find(x => x.role === role);
    if (!c) throw new Error(`ctSave: среди кандидатов нет ${role}`);
    apply(db, s, { kind: 'hire', id: c.id });
    apply(db, s, { kind: 'assign', id: c.id, room: ct });
  }
  apply(db, s, { kind: 'nextDay' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue[0];
  const departments = s.patients[id].departments;
  if (!departments?.includes('dept.trauma')) throw new Error('ctSave: смотровая приёмного не работает — травму не принимают');
  // сотрясение с рвотой, без оглушения: КТ показана, после неё — дома
  let seed = 4700;
  const has = (p: ReturnType<typeof generatePatient>, f: string) => p.truth.findings.some(x => x.f === f);
  let patient = generatePatient(db, seed, { department: 'dept.trauma', departments, season: 'winter', primary: 'cond.concussion', params: {} });
  while (!has(patient, 'sym.vomiting') || has(patient, 'sign.gcs_low')) patient = generatePatient(db, ++seed, { department: 'dept.trauma', departments, season: 'winter', primary: 'cond.concussion', params: {} });
  s.patients[id].patient = patient;
  apply(db, s, { kind: 'call', id });
  for (const exam of ['exam.ask_head_injury', 'exam.neuro_exam', 'exam.ct_head']) apply(db, s, { kind: 'exam', exam });
  for (let i = 0; i < 20 && s.patients[id].pending.length > 0; i++) apply(db, s, { kind: 'waitResults' });
  if (!s.patients[id].results.some(r => r.exam === 'exam.ct_head')) throw new Error('ctSave: КТ не пришла');
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
}

/**
 * Песочница (spec 2026-10-chapter-3, часть 41а): справа — смотровая приёмного с монитором, кабинет КТ и
 * ниже — ПИТ на две койки. Первая машина скорой везёт ишемический инсульт в окне: 2 часа от начала, NIHSS
 * 5 и больше, без окклюзии и без нарушения глотания. Он лежит в смотровой и вызван; осмотр, расспрос,
 * глюкоза, КТ, вопросы перед тромболизисом и тест глотания готовы («Студент»: без ошибок).
 */
function strokeSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const c = x.truth.conditions[0].params;
    return x.age >= 40 && x.truth.values['hx.onset_hours'] === 2 && c.minor === 'no' && c.thrombectomy === 'no' && c.dysphagia === 'no'
      && x.complaints.includes('sym.weakness_one_side') && !x.truth.risks.some(r => r === 'risk.anticoagulants' || r === 'risk.bleeding_tendency');
  };
  return neuroSave('cond.stroke_ischemic', fits, ['exam.neuro_exam', 'exam.ask_stroke', 'exam.glucometer', 'exam.ct_head', 'exam.ask_lysis', 'exam.swallow_test']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 41б): первая машина скорой везёт транзиторную ишемическую
 * атаку высокого риска — 60 лет и старше, слабость прошла, длилось час и дольше, давление высокое; всё,
 * что меняет баллы ABCD2, проверено.
 */
function tiaSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const has = (f: string) => x.truth.findings.some(y => y.f === f);
    return x.age >= 60 && has('sym.transient_weakness') && has('hx.tia_long') && has('vital.bp_high') && !x.truth.risks.includes('risk.allergy_nsaid');
  };
  return neuroSave('cond.tia', fits, ['exam.neuro_exam', 'exam.ask_tia', 'exam.vitals', 'exam.ask_chronic', 'exam.ct_head', 'exam.ask_allergies']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 41в): первая машина скорой везёт внутримозговое кровоизлияние —
 * гематома до 30 см³, давление 140 и выше, без антикоагулянтов и без нарушения глотания; осмотр,
 * расспрос, давление, КТ, вопросы перед тромболизисом и тест глотания готовы.
 */
function ichSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const c = x.truth.conditions[0].params;
    return x.age >= 40 && c.volume === 'small' && c.sbp140 === 'no' && c.reversal === 'no' && c.dysphagia === 'no'
      && x.complaints.includes('sym.weakness_one_side') && !x.truth.risks.includes('risk.allergy_nsaid');
  };
  return neuroSave('cond.ich', fits, ['exam.neuro_exam', 'exam.ask_stroke', 'exam.vitals', 'exam.ct_head', 'exam.ask_lysis', 'exam.swallow_test']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 42а): первая машина скорой везёт трепетание предсердий — стабильное,
 * меньше 48 часов, с порога CHA₂DS₂-VASc; без астмы — бета-адреноблокатор можно; ЭКГ у постели, давление,
 * хронические болезни и начало готовы.
 */
function afSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const c = x.truth.conditions[0].params;
    return x.age >= 40 && c.type === 'flutter' && c.unstable === 'no' && c.recent === 'yes' && c.oac === 'yes'
      && !x.truth.conditions.some(k => k.id === 'cond.asthma') && x.truth.risks.length <= 2;
  };
  return neuroSave('cond.af', fits, ['exam.ecg', 'exam.vitals', 'exam.ask_chronic', 'exam.ask_onset']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 42б): первая машина скорой везёт приступ наджелудочковой тахикардии —
 * стабильный, без астмы: трифосаденин можно; ЭКГ у постели, пульс, давление и хронические болезни готовы.
 */
function svtSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => x.age >= 15 && x.truth.conditions[0].params.unstable === 'no'
    && !x.truth.conditions.some(k => k.id === 'cond.asthma') && x.truth.risks.length <= 2;
  return neuroSave('cond.svt', fits, ['exam.ecg', 'exam.vitals', 'exam.ask_chronic']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 42в): первая машина скорой везёт полную АВ-блокаду с широким
 * выскальзывающим ритмом и низким давлением, без фибрилляции предсердий в прошлом; ЭКГ у постели, пульс,
 * давление и хронические болезни готовы.
 */
function avbSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const c = x.truth.conditions[0].params;
    return x.age >= 50 && c.block === 'wide' && c.unstable === 'yes' && !x.truth.risks.includes('risk.atrial_fibrillation') && x.truth.risks.length <= 2;
  };
  return neuroSave('cond.av_block', fits, ['exam.ecg', 'exam.vitals', 'exam.ask_chronic']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 43а): первая машина скорой везёт расслоение аорты типа B — без астмы и
 * ХОБЛ: бета-адреноблокатор можно; ЭКГ у постели, давление на обеих руках, хронические болезни и
 * КТ-ангиография груди готовы.
 */
function adSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => x.age >= 40 && x.truth.conditions[0].params.type === 'b'
    && !x.truth.conditions.some(k => k.id === 'cond.asthma' || k.id === 'cond.copd') && x.truth.risks.length <= 2;
  return neuroSave('cond.aortic_dissection', fits, ['exam.ecg', 'exam.bp_both_arms', 'exam.ask_chronic', 'exam.cta_chest']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 43б): первая машина скорой везёт ТЭЛА низкого риска — без шока и
 * расширенного правого желудочка, sPESI 0, сатурация 90 и выше; жалоба — внезапная одышка: расспрос о ноге,
 * хронические болезни, пульс и давление и КТ-ангиография груди готовы.
 */
function peSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const k = x.truth.conditions[0].params;
    return x.age >= 40 && x.complaints.includes('sym.dyspnea_sudden') && k.shock === 'no' && k.rv === 'no' && k.spesi === 'no' && k.spo2_below90 === 'no' && x.truth.risks.length <= 2;
  };
  return neuroSave('cond.pe', fits, ['exam.ask_chronic', 'exam.ask_leg', 'exam.vitals', 'exam.cta_chest']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 43в): первая машина скорой везёт острую декомпенсацию сердечной
 * недостаточности с отёком лёгких, сатурация 90 и выше; расспрос, пульс и давление, лёгкие, NT-proBNP и снимок груди
 * готовы.
 */
function adhfSave(difficulty: 'student' | 'doctor' = 'student'): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const k = x.truth.conditions[0].params;
    return x.age >= 50 && k.type === 'edema' && k.spo2_below90 === 'no' && x.truth.risks.length <= 3 && x.complaints.includes('sym.dyspnea');
  };
  return neuroSave('cond.adhf', fits, ['exam.ask_chronic', 'exam.ask_complaints', 'exam.vitals', 'exam.lung_auscultation', 'exam.nt_probnp', 'exam.xray_chest'], { difficulty });
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 43г): первая машина скорой везёт гипертонический криз с энцефалопатией —
 * жалоба на резкий подъём давления, оглушение и тошнота; ЭКГ у постели — первой (срок 15 минут), затем расспрос,
 * давление, неврологический осмотр и глазное дно. Без тошноты, рвоты и пелены одно оглушение «идеальный врач» мог
 * бы счесть ошибкой осмотра: подъём без поражения органов вдесятеро чаще.
 */
function crisisSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const k = x.truth.conditions[0].params;
    return x.age >= 45 && k.organ === 'encephalopathy' && x.truth.risks.length <= 3 && x.complaints.includes('sym.bp_surge')
      && ['sign.gcs_low', 'sym.nausea'].every(f => x.truth.findings.some(y => y.f === f));
  };
  return neuroSave('cond.hypertensive_crisis', fits, ['exam.ecg', 'exam.ask_chronic', 'exam.ask_complaints', 'exam.ask_abdomen', 'exam.vitals', 'exam.neuro_exam', 'exam.fundoscopy']);
}

/**
 * Песочница с приёмным, КТ, ПИТ и кабинетом УЗИ (часть 43д): первая машина скорой везёт острый перикардит низкого
 * риска — боль, легче сидя с наклоном вперёд, подъём ST почти везде с депрессией PQ на ЭКГ у постели и выпот на УЗИ
 * сердца; без аллергии на НПВС. Готовы ЭКГ, хронические болезни, расспрос о боли, аускультация сердца, СРБ, тропонин и
 * УЗИ сердца.
 */
function periSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const k = x.truth.conditions[0].params;
    return x.age >= 25 && k.form === 'typical' && x.complaints.includes('sym.pericardial_pain') && x.truth.risks.length <= 2 && !x.truth.risks.includes('risk.allergy_nsaid')
      && ['ecg.pericarditis', 'img.echo_effusion'].every(f => x.truth.findings.some(y => y.f === f));
  };
  return neuroSave('cond.pericarditis', fits, ['exam.ecg', 'exam.ask_chronic', 'exam.ask_chest_pain', 'exam.heart_auscultation', 'exam.crp', 'exam.troponin_hs', 'exam.echo'], { ultrasound: true });
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 44а): первая машина скорой везёт тяжёлую гипогликемию от сульфонилмочевины —
 * спутанность со слов родных, оглушение, глюкоза ниже 3,0; без нарушения речи. Готовы хронические болезни,
 * неврологический осмотр, глюкометр и расспрос о лекарствах.
 */
function hypoSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const k = x.truth.conditions[0].params;
    return k.severity === 'severe' && k.drug === 'sulfonylurea' && k.speech === 'no' && x.truth.risks.length <= 2 && x.complaints.includes('sym.confusion');
  };
  return neuroSave('cond.hypoglycemia', fits, ['exam.ask_chronic', 'exam.neuro_exam', 'exam.glucometer', 'exam.ask_meds']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 44б): первая машина скорой везёт невропатию лицевого нерва — умеренную,
 * в первые 72 часа, глаз не закрывается; перекосило лицо, и только. Готовы неврологический осмотр, расспрос при
 * инсульте и глюкометр.
 */
function bellSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const k = x.truth.conditions[0].params;
    return k.severity === 'moderate' && k.h72 === 'yes' && k.eye === 'yes' && x.truth.risks.length <= 2 && x.complaints.includes('sym.face_droop');
  };
  return neuroSave('cond.bell_palsy', fits, ['exam.neuro_exam', 'exam.ask_stroke', 'exam.glucometer']);
}

/**
 * Песочница с приёмным, КТ и ПИТ (часть 44в): первая машина скорой везёт эпилептический статус у больного эпилепсией —
 * судороги не прекращаются, сатурация 90 и выше. Готов только глюкометр: противосудорожное — в первые 5 минут.
 */
function statusSave(): { save: string; id: string } {
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const k = x.truth.conditions[0].params;
    return k.history === 'epilepsy' && k.spo2_below90 === 'no' && x.truth.risks.length <= 2 && x.complaints.includes('sym.seizure_ongoing');
  };
  return neuroSave('cond.status_epilepticus', fits, ['exam.glucometer']);
}

/**
 * Больница с приёмным, КТ и ПИТ; первую машину скорой подменяет больной `primary`, для которого верно `fits`; сделаны
 * `exams`. С `ultrasound` (часть 43д) — ещё кабинет УЗИ под старым зданием, коридор к нему продлён влево.
 */
function neuroSave(primary: string, fits: (x: ReturnType<typeof generatePatient>) => boolean, exams: string[], extra: { ultrasound?: boolean; difficulty?: 'student' | 'doctor' } = {}): { save: string; id: string } {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 25, season: 'winter', difficulty: extra.difficulty ?? 'student', start: 'clinic', budget: db.economy.sandbox.budgets.generous });
  // томограф дороже «щедрого» бюджета
  s.economy!.cash = 8_000_000;
  const cells: [number, number][] = [];
  for (let x = 29; x <= 38; x++) for (let y = 7; y <= 9; y++) cells.push([x, y]);
  for (let y = 10; y <= 16; y++) cells.push([38, y]);
  for (let x = 29; x <= 38; x++) for (let y = 17; y <= 19; y++) cells.push([x, y]);
  apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells } });
  const room = (type: string, size: 'S' | 'M', x: number, y: number, rot: 0 | 2, equipment: string[]) => {
    apply(db, s, { kind: 'build', cmd: { kind: 'room', type, size, x, y, rot } });
    const id = s.hospital!.rooms[s.hospital!.rooms.length - 1].id;
    for (const e of equipment) apply(db, s, { kind: 'build', cmd: { kind: 'buy', room: id, equipment: e } });
    return id;
  };
  const er = room('room.emergency', 'M', 29, 1, 0, ['eq.monitor_defib']);
  const ct = room('room.ct', 'M', 29, 10, 2, ['eq.ct_16']);
  const icu = room('room.icu', 'S', 29, 20, 2, ['eq.monitor_defib', 'eq.monitor_defib']);
  const hires: [string, string][] = [['role.radiographer', ct], ['role.radiologist', ct], ['role.nurse', icu], ['role.anesthetist', icu]];
  if (extra.ultrasound) {
    const way: [number, number][] = [];
    for (let x = 20; x <= 28; x++) for (let y = 17; y <= 19; y++) way.push([x, y]);
    apply(db, s, { kind: 'build', cmd: { kind: 'corridor', cells: way } });
    hires.push(['role.sonographer', room('room.ultrasound', 'S', 21, 20, 2, ['eq.us_basic'])]);
  }
  apply(db, s, { kind: 'buildEnd' });
  apply(db, s, { kind: 'assign', id: s.staff!.find(m => m.role === 'role.nurse' && m.room === 'r7')!.id, room: er });
  for (const [role, to] of hires) {
    const c = s.candidates!.find(x => x.role === role && !s.staff!.some(m => m.id === x.id));
    if (!c) throw new Error(`neuroSave: среди кандидатов нет ${role}`);
    apply(db, s, { kind: 'hire', id: c.id });
    apply(db, s, { kind: 'assign', id: c.id, room: to });
  }
  apply(db, s, { kind: 'nextDay' });
  const p = Object.values(s.patients).filter(q => q.kind === 'ambulance' && q.status === 'coming').sort((a, b) => a.arriveT - b.arriveT)[0];
  if (!p?.departments?.includes('dept.neurology')) throw new Error('neuroSave: кабинет КТ не работает — неврологию не принимают');
  const make = (seed: number) => generatePatient(db, seed, { department: 'dept.neurology', departments: p.departments!, season: 'winter', primary });
  let seed = 4800;
  while (!fits(make(seed))) seed++;
  p.patient = make(seed);
  for (let i = 0; i < 600 && p.status === 'coming'; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  apply(db, s, { kind: 'sort', id: p.id, triage: p.scale!.triage });
  apply(db, s, { kind: 'call', id: p.id });
  for (const exam of exams) apply(db, s, { kind: 'exam', exam });
  for (let i = 0; i < 20 && p.pending.length > 0; i++) apply(db, s, { kind: 'waitResults' });
  const missing = exams.filter(e => !p.results.some(r => r.exam === e));
  if (missing.length > 0) throw new Error(`neuroSave: не пришло ${missing.join(', ')}`);
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id: p.id };
}

/** «Смена» в амбулатории, «Студент»: первым в очереди — стабильная стенокардия напряжения (часть 39г). */
function anginaSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newShift(db, { seed: 46, season: 'winter', difficulty: 'student' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue[0];
  for (let seed = 9500; ; seed++) {
    const x = generatePatient(db, seed, { department: 'dept.therapy', season: 'winter', primary: 'cond.angina_stable', params: { fc: 'i_ii' } });
    if (x.age >= 50 && x.truth.risks.length === 0 && x.truth.conditions.length === 1) {
      s.patients[id].patient = x;
      return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
    }
  }
}

/**
 * «Смена» в амбулатории, «Студент» (часть 110, spec 2026-11-tb): первым в очереди — туберкулёз лёгких справа с распадом,
 * кашель дольше трёх недель, в мокроте — КУМ. Готовы расспрос о начале, общий расспрос, снимок груди и мокрота.
 */
function tbSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newShift(db, { seed: 46, season: 'winter', difficulty: 'student' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue[0];
  const make = (seed: number) => generatePatient(db, seed, { department: 'dept.therapy', season: 'winter', primary: 'cond.pulmonary_tb' });
  const fits = (x: ReturnType<typeof generatePatient>) => {
    const k = x.truth.conditions[0].params;
    const has = (f: string) => x.truth.findings.some(y => y.f === f);
    return x.age >= 25 && k.cavity === 'yes' && k.side === 'right' && x.truth.conditions.length === 1 && x.truth.risks.length <= 2
      && ['img.cxr_tb', 'img.cxr_cavity', 'lab.afb_sputum', 'sym.cough_3w'].every(has) && x.complaints.includes('sym.cough');
  };
  let seed = 9900;
  while (!fits(make(seed))) seed++;
  s.patients[id].patient = make(seed);
  apply(db, s, { kind: 'call', id });
  const p = s.patients[id];
  const exams = ['exam.ask_onset', 'exam.ask_general', 'exam.xray_chest', 'exam.sputum_afb'];
  for (const exam of exams) apply(db, s, { kind: 'exam', exam });
  for (let i = 0; i < 20 && p.pending.length > 0; i++) apply(db, s, { kind: 'waitResults' });
  const missing = exams.filter(e => !p.results.some(r => r.exam === e));
  if (missing.length > 0) throw new Error(`tbSave: не пришло ${missing.join(', ')}`);
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
}

/** Практика на «Практиканте» (spec 2026-10-trainee): первый в очереди — с жалобой. */
function traineeSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newShift(db, { seed: 47, season: 'winter', difficulty: 'trainee' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue.find(q => s.patients[q].patient.complaints.length > 0);
  if (!id) throw new Error('traineeSave: в очереди нет пациента с жалобой');
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
}

/**
 * Практика на «Практиканте» (часть 94, spec 2026-10-trainee-hint): первым в очереди — с аппендицитом и жалобами, при
 * которых опасное не исключено и есть чем проверить.
 */
function traineeDangerSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newShift(db, { seed: 47, season: 'winter', difficulty: 'trainee' });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const id = s.queue[0];
  for (let seed = 9600; seed < 9800; seed++) {
    const x = generatePatient(db, seed, { department: 'dept.therapy', season: 'winter', primary: 'cond.appendicitis' });
    if (x.complaints.length === 0) continue;
    const danger = makeCaseView({
      version: 0, patient: x, clock: 600, minutesSpent: 0, money: 0, step: 0, arrived: [], pending: [], meanwhile: [], done: [],
      draft: { treatments: [], setting: 'home' }, difficulty: 'trainee',
    }).danger;
    if (danger?.causes.some(c => !c.excluded && c.check.length > 0)) {
      s.patients[id].patient = x;
      return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s }), id };
    }
  }
  throw new Error('traineeDangerSave: нет пациента с опасной причиной');
}

/**
 * «Испытания» (часть 91, spec 2026-10-challenges): «Смена» в амбулатории практики с «Нелюдимым врачом» и «Скупым
 * главврачом»; первый пришедший — в очереди. Записана «позже всех» — её берёт «Продолжить».
 */
function challengeSave(): { save: string; id: string } {
  const { db } = buildDb();
  const s = newSingle(db, { seed: 47, season: 'winter', difficulty: 'student', venue: 'preset.clinic', challenges: ['mute', 'thrifty'] });
  for (let i = 0; i < 600 && s.queue.length === 0; i++) apply(db, s, { kind: 'advance', seconds: 60 });
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: '9999-12-31T00:00:00.000Z', data: s }), id: s.queue[0] };
}

/**
 * Сценарий «Зимний грипп» (часть 91, spec 2026-10-scenarios) в амбулатории практики в конце первой смены: все приняты —
 * «Закрыть день». Записан позже всех — его берёт «Продолжить».
 */
function scenarioEndOfDaySave(): string {
  const { db } = buildDb();
  const s = newScenario(db, { seed: 44, season: 'winter', difficulty: 'student', venue: 'preset.clinic', scenario: 'flu' });
  const see = () => {
    apply(db, s, { kind: 'call', id: s.queue[0] });
    apply(db, s, { kind: 'exam', exam: 'exam.ask_complaints' });
    apply(db, s, { kind: 'diagnose', id: 'cond.arvi' });
    apply(db, s, { kind: 'finish' });
  };
  apply(db, s, { kind: 'advance', seconds: 3600 });
  for (let i = 0; i < 2 && s.queue.length > 0; i++) see();
  apply(db, s, { kind: 'advance', seconds: 6 * 3600 });
  while (s.queue.length > 0) see();
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: '9999-12-31T23:59:59.000Z', data: s });
}

/** Песочница до открытия: готовая амбулатория, бюджет «обычный» — экран «Перед открытием». */
/**
 * Карьера 2, у которой глава 1 выполнена к концу дня 3 (spec 2026-09-chapter-2, часть 34): переход
 * в районную больницу — без сорока приёмов. Итоги трёх дней, задания и письма — как их записала бы
 * игра; день закрыт.
 */
function chapterDoneSave(): string {
  const { db } = buildDb();
  const s = newCampaign(db, { seed: 8, season: 'winter', difficulty: 'student', career: 2 });
  const ch = db.chapters['chapter.district'];
  // по дню на основное задание: лаборатория, сорок приёмов, три дня без лишнего антибиотика
  const done: [string, string[]][] = [['lab', ['firstDay', 'labDone']], ['seen', ['seenDone']], ['antibiotics', ['antibioticsDone', 'end']]];
  s.day = 3;
  s.history = done.map(([mission, letters], i) => ({
    day: i + 1, arrived: 15, seen: 15, left: 0, unseen: 0, correct: 13, partly: 1, wrong: 1, grades: { A: 9, B: 4, C: 2, D: 0 }, money: 0, returnsPlanned: 0, returnsToday: 0,
    campaign: { done: [mission], letters },
  }));
  done.forEach(([mission, letters], i) => {
    s.campaign!.done[mission] = i + 1;
    s.campaign!.letters.push(...letters.map(id => ({ id, day: i + 1, read: true })));
  });
  s.summary = { ...s.history[2], grades: { ...s.history[2].grades } };
  s.campaign!.complete = 3;
  // подсказки главы 1 показаны в ней; подсказки главы 2 — впереди
  s.campaign!.tips = { shown: Object.values(db.tips).filter(t => !t.chapter).map(t => t.id) };
  if (!ch.missions.filter(m => m.main).every(m => s.campaign!.done[m.id])) throw new Error('глава 1: не все основные задания в сохранении');
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: '2026-09-30T00:00:00.000Z', data: s });
}

/**
 * Карьера 3 (spec 2026-10-chapter-3, часть 45а): глава 2 выполнена в первый же свой день; первый пришедший
 * сам лежит в палате — переход в главу 3 с крылом его не ждёт.
 */
function chapter2DoneSave(): string {
  const { db } = buildDb();
  const s = newCampaign(db, { seed: 9, season: 'winter', difficulty: 'student', career: 3, chapter: 'chapter.hospital' });
  apply(db, s, { kind: 'nextDay' });
  const walkIn = () => Object.values(s.patients).find(p => p.status === 'waiting' && p.kind !== 'ambulance' && !p.bay);
  for (let i = 0; i < 6 * 60 && !walkIn(); i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const p = walkIn();
  if (!p) throw new Error('глава 2: никто не пришёл сам');
  apply(db, s, { kind: 'call', id: p.id });
  apply(db, s, { kind: 'diagnose', id: p.patient.truth.conditions[0].id });
  apply(db, s, { kind: 'setting', setting: 'admit' });
  apply(db, s, { kind: 'finish' });
  if (p.status !== 'admitted') throw new Error('глава 2: пришедший сам не лёг в палату');
  apply(db, s, { kind: 'closeDay' });
  const ch = db.chapters['chapter.hospital'];
  for (const m of ch.missions) if (m.main) s.campaign!.done[m.id] = s.day;
  s.campaign!.letters = [...s.campaign!.letters, { id: 'end', day: s.day }].map(l => ({ ...l, read: true }));
  s.campaign!.complete = s.day;
  s.campaign!.tips = { shown: Object.values(db.tips).map(t => t.id) };
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: '2026-10-05T00:00:00.000Z', data: s });
}

/**
 * Карьера 3 с начала главы 3 (spec 2026-10-chapter-3, часть 45б): районная больница с крылом, кабинет КТ работает —
 * первая смена отделения с заведующей; подсказки прежних глав уже показаны, письма прочитаны. Кто из заданных
 * пришёл сам с параличом лица и кого скорая привезла с инсультом — по плану дня (он по зерну) на копии.
 */
function chapter3StartSave(): { save: string; palsy: string; stroke: string } {
  const { db } = buildDb();
  const s = newCampaign(db, { seed: 10, season: 'winter', difficulty: 'student', career: 3, chapter: 'chapter.vascular' });
  s.campaign!.letters = s.campaign!.letters.map(l => ({ ...l, read: true }));
  s.campaign!.tips = { shown: Object.values(db.tips).filter(t => t.chapter !== 'chapter.vascular').map(t => t.id) };
  const day = structuredClone(s);
  apply(db, day, { kind: 'nextDay' });
  const palsy = Object.values(day.patients).find(p => p.kind !== 'ambulance' && p.patient.truth.conditions[0].id === 'cond.bell_palsy');
  if (!palsy) throw new Error('глава 3: паралич лица не пришёл');
  // инсульт — после паралича лица (часть 46в: заданные приходят по порядку и не разом)
  const stroke = Object.values(day.patients).find(p => p.kind === 'ambulance' && p.arriveT > palsy.arriveT && p.patient.truth.conditions[0].id === 'cond.stroke_ischemic');
  if (!stroke) throw new Error('глава 3: инсульт по скорой не пришёл');
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: '2026-10-06T00:00:00.000Z', data: s }), palsy: palsy.id, stroke: stroke.id };
}

/**
 * Карьера 3 — снова (spec 2026-10-chapter-4, часть 61в; карьер три, сценарий главы 3 в ней уже прошёл): глава 3 выполнена в
 * первый же свой день; первый пришедший сам лежит в палате — переход в городскую больницу его не ждёт: лежащих долечат
 * врачи районной больницы (часть 61б).
 */
function chapter3DoneSave(): string {
  const { db } = buildDb();
  const s = newCampaign(db, { seed: 11, season: 'winter', difficulty: 'student', career: 3, chapter: 'chapter.vascular' });
  apply(db, s, { kind: 'nextDay' });
  const walkIn = () => Object.values(s.patients).find(p => p.status === 'waiting' && p.kind !== 'ambulance' && !p.bay);
  for (let i = 0; i < 6 * 60 && !walkIn(); i++) apply(db, s, { kind: 'advance', seconds: 60 });
  const p = walkIn();
  if (!p) throw new Error('глава 3: никто не пришёл сам');
  apply(db, s, { kind: 'call', id: p.id });
  apply(db, s, { kind: 'diagnose', id: p.patient.truth.conditions[0].id });
  apply(db, s, { kind: 'setting', setting: 'admit' });
  apply(db, s, { kind: 'finish' });
  if (p.status !== 'admitted') throw new Error('глава 3: пришедший сам не лёг в палату');
  apply(db, s, { kind: 'closeDay' });
  const ch = db.chapters['chapter.vascular'];
  for (const m of ch.missions) if (m.main) s.campaign!.done[m.id] = s.day;
  s.campaign!.letters = [...s.campaign!.letters, { id: 'end', day: s.day }].map(l => ({ ...l, read: true }));
  s.campaign!.complete = s.day;
  s.campaign!.tips = { shown: Object.values(db.tips).filter(t => t.chapter !== 'chapter.city').map(t => t.id) };
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: '2026-10-12T00:00:00.000Z', data: s });
}

/**
 * Карьера 3 с начала главы 4 (spec 2026-10-chapter-4, часть 60б): городская больница — вся, как в «Смене» (реанимация,
 * боксы, эндоскопия и специалисты — на местах), первая смена с заведующей реанимацией; подсказки прежних глав показаны,
 * письма прочитаны. Кто из заданных — по плану дня (он по зерну) на копии.
 */
function chapter4StartSave(): { save: string; sepsis: string; tear: string; dry: string } {
  const { db } = buildDb();
  const s = newCampaign(db, { seed: 12, season: 'winter', difficulty: 'student', career: 3, chapter: 'chapter.city' });
  const city = db.presets[db.chapters['chapter.city'].preset];
  s.hospital = presetHospital(db, city, [s.hospital!.w, s.hospital!.h]).hospital;
  s.staff = presetStaff(db, city);
  s.campaign!.letters = s.campaign!.letters.map(l => ({ ...l, read: true }));
  s.campaign!.tips = { shown: Object.values(db.tips).filter(t => t.chapter !== 'chapter.city').map(t => t.id) };
  const day = structuredClone(s);
  apply(db, day, { kind: 'nextDay' });
  const ps = Object.values(day.patients).sort((a, b) => a.arriveT - b.arriveT);
  const primary = (p: (typeof ps)[number]) => p.patient.truth.conditions[0];
  const sepsis = ps.find(p => p.kind === 'ambulance' && primary(p).id === 'cond.sepsis');
  const tear = ps.find(p => p.kind !== 'ambulance' && primary(p).id === 'cond.mallory_weiss');
  const dry = ps.find(p => p.kind !== 'ambulance' && primary(p).id === 'cond.gastroenteritis' && primary(p).params.severity === 'severe');
  if (!sepsis || !tear || !dry) throw new Error('глава 4: заданные первой смены не пришли');
  return { save: JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: '2026-10-12T00:00:00.000Z', data: s }), sepsis: sepsis.id, tear: tear.id, dry: dry.id };
}

function sandboxFreshSave(): string {
  const { db } = buildDb();
  const s = newSandbox(db, { seed: 5, season: 'winter', difficulty: 'student', start: 'clinic', budget: db.economy.sandbox.budgets.normal });
  return JSON.stringify({ schemaVersion: SHIFT_SCHEMA_VERSION, savedAt: 'e2e', data: s });
}

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
const errors: string[] = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });

try {
  // оговорка первого запуска — отдельным экраном, до меню; закрыли — больше её нет
  await page.goto(base);
  await page.getByTestId('accept-disclaimer').waitFor({ timeout: 30_000 });
  await page.screenshot({ path: join(OUT, '01-disclaimer.png') });
  check((await page.getByTestId('menu-quick').count()) === 0, 'первый запуск: оговорка — до меню');
  await page.getByTestId('accept-disclaimer').click();
  // потом — имя и пол врача: имя уже подставлено, пол меняет подсказанное имя
  await page.getByTestId('doctor-first').waitFor({ timeout: 5000 });
  const suggested = await page.getByTestId('doctor-first').inputValue();
  const other = (await page.getByTestId('doctor-sex-f').getAttribute('aria-selected')) === 'true' ? 'm' : 'f';
  await page.getByTestId(`doctor-sex-${other}`).click();
  const resuggested = await page.getByTestId('doctor-last').inputValue();
  check(suggested.length > 0 && resuggested.length > 0, `первый запуск: имя врача подставлено — ${suggested}, после смены пола — ${await page.getByTestId('doctor-first').inputValue()} ${resuggested}`);
  await page.getByTestId('doctor-sex-f').click();
  await page.getByTestId('doctor-first').fill('Анна');
  await page.getByTestId('doctor-last').fill('Петрова');
  await page.getByTestId('doctor-portrait-2').click();
  check((await page.getByTestId('doctor-portrait-2').getAttribute('aria-checked')) === 'true', 'первый запуск: портрет врача выбран — третий из шести');
  await page.screenshot({ path: join(OUT, '01-doctor.png') });
  await page.getByTestId('doctor-submit').click();
  await page.getByTestId('menu-settings').waitFor({ timeout: 5000 });
  // бейдж врача и «Случай дня» на виду (0.6.5, вопрос 47 — вариант А)
  const badgeLabel = (await page.getByTestId('menu-badge').getAttribute('aria-label')) ?? '';
  check(badgeLabel === 'Профиль: Анна Петрова, интерн; пока ни одного приёма' && (await text(page, 'menu-badge')).includes('Анна Петрова'), `меню: бейдж врача — «${badgeLabel}»`);
  const dailyLabel = (await page.getByTestId('menu-daily').getAttribute('aria-label')) ?? '';
  check(dailyLabel.startsWith('Случай дня, ') && dailyLabel.endsWith('один пациент в день, одинаковый у всех'), `меню: «Случай дня» — не в подменю: «${dailyLabel}»`);
  // сводка карьеры (часть 102, вопрос 69): карьеры ещё нет — путь кампании по главам
  check((await text(page, 'menu-career')).startsWith('Кампания — четыре главы') && (await text(page, 'menu-career')).includes('Участок → Приёмное'),
    `меню: сводка карьеры — путь кампании: ${(await text(page, 'menu-career')).replace(/\n/g, ' · ')}`);
  await page.screenshot({ path: join(OUT, '01-menu.png') });
  check(!(await page.getByTestId('menu-campaign').isDisabled()) && await page.getByTestId('menu-quick').isVisible(), 'меню: кампания, быстрая игра, энциклопедия, профиль, настройки');
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 30_000 });
  check((await page.getByTestId('accept-disclaimer').count()) === 0, 'оговорка — только при первом запуске');

  // настройки сохраняются; «Об игре» — версия, оговорка, почта, источники базы
  await page.getByTestId('menu-settings').click();
  await page.getByTestId('settings-vibration').waitFor({ timeout: 5000 });
  const vibration = () => page.getByTestId('settings-vibration').getAttribute('aria-checked');
  const quiet = () => page.getByTestId('sound-1').getAttribute('aria-selected');
  check((await vibration()) === 'true' && (await page.getByTestId('sound-3').getAttribute('aria-selected')) === 'true', 'настройки: по умолчанию вибрация включена, звук громкий');
  check((await page.getByTestId('settings-ambience').getAttribute('aria-checked')) === 'true', 'настройки: фон амбулатории по умолчанию включён');
  // Музыка по умолчанию — «Средне». Звучание и пауза проверяются отдельным сценарием.
  const music = (k: number) => page.getByTestId(`music-${k}`).getAttribute('aria-selected');
  check((await music(2)) === 'true', 'настройки: музыка по умолчанию — «Средне»');
  // «мягкий режим» (spec 2026-09-chapter-2, часть 28б): по умолчанию выключен
  check((await page.getByTestId('settings-soft').getAttribute('aria-checked')) === 'false' && (await text(page, 'settings-soft')).includes('перевод в областную больницу'),
    `настройки: мягкий режим — выключен, ${(await text(page, 'settings-soft')).replace(/\n/g, ' · ')}`);
  // часть 105: подсказки полосой над картой — включены
  check((await page.getByTestId('settings-hint-strips').getAttribute('aria-checked')) === 'true' && (await text(page, 'settings-hint-strips')).includes('Похоже на'),
    `настройки: подсказки полосой — включены, ${(await text(page, 'settings-hint-strips')).replace(/\n/g, ' · ')}`);
  // больные (spec 2026-10-variety): по умолчанию — «Реализм», выбор остаётся после перезапуска
  check((await page.getByTestId('patients-real').getAttribute('aria-checked')) === 'true' && (await text(page, 'patients-varied')).includes('редкие болезни чаще'),
    `настройки: больные — «Реализм»; ${(await text(page, 'patients-varied')).replace(/\n/g, ' · ')}`);
  // умения врача (spec 2026-10-skills, часть 75): по умолчанию включены
  check((await page.getByTestId('settings-skills').getAttribute('aria-checked')) === 'true' && (await text(page, 'settings-skills')).includes('уровни специальностей'),
    `настройки: умения врача — включены, ${(await text(page, 'settings-skills')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('settings-vibration').click();
  await page.getByTestId('sound-1').click();
  await page.getByTestId('music-0').click();
  await page.getByTestId('patients-varied').click();
  await page.screenshot({ path: join(OUT, '10-settings.png'), fullPage: true });
  await page.goto(`${base}/settings`);
  await page.getByTestId('settings-vibration').waitFor({ timeout: 10_000 });
  check((await vibration()) === 'false' && (await quiet()) === 'true', 'настройки: вибрация и громкость — те же после перезапуска');
  check((await music(0)) === 'true', 'настройки: музыка «Выкл» — та же после перезапуска');
  // «Разнообразие» — тоже; дальше сценарий — на частотах жизни
  check((await page.getByTestId('patients-varied').getAttribute('aria-checked')) === 'true', 'настройки: «Разнообразие» — то же после перезапуска');
  await page.getByTestId('patients-real').click();
  // «свои больные» (spec 2026-10-own-patients, часть 76): по умолчанию ничего; отмеченная группа — та же после
  // перезапуска; дальше сценарий — без неё
  check((await page.locator('[data-testid^="mine-"][aria-checked="false"]').count()) === 10 && (await page.locator('[data-testid^="mine-"]').count()) === 10,
    `настройки: свои больные — ничего не отмечено из ${await page.locator('[data-testid^="mine-"]').count()}`);
  await page.getByTestId('mine-heart').click();
  // настройка пишется в хранилище не сразу (`updateSettings`): перезапуск — когда записана
  await page.waitForFunction(() => Object.keys(localStorage).some(k => k.includes('settings') && /"mine":\s*\[\s*"heart"/.test(localStorage.getItem(k) ?? '')), undefined, { timeout: 10_000 });
  await page.goto(`${base}/settings`);
  await page.getByTestId('mine-heart').waitFor({ timeout: 10_000 });
  check((await page.getByTestId('mine-heart').getAttribute('aria-checked')) === 'true', 'настройки: «Сердце и сосуды» — отмечено и после перезапуска');
  // 0.5.20: плитками; сколько отмечено — словами, и «Снять все отметки»
  const mineStatus = await page.getByTestId('settings-mine-status').innerText();
  check(mineStatus.startsWith('Отмечена 1'), `настройки: свои больные — «${mineStatus}»`);
  await page.getByTestId('settings-mine-clear').click();
  check((await page.locator('[data-testid^="mine-"][aria-checked="true"]').count()) === 0 && (await page.getByTestId('settings-mine-clear').count()) === 0,
    'настройки: «Снять все отметки» — ничего не отмечено');
  // «Меньше движения» (ADR 0023 устава): у сценария в телефоне движение не уменьшено — выключено; включённое — то же
  // после перезапуска; дальше сценарий — с движением
  const lessMotion = () => page.getByTestId('settings-less-motion').getAttribute('aria-checked');
  check((await lessMotion()) === 'false' && (await text(page, 'settings-less-motion')).includes('как в телефоне'),
    `настройки: меньше движения — выключено, ${(await text(page, 'settings-less-motion')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('settings-less-motion').click();
  await page.waitForFunction(() => Object.keys(localStorage).some(k => k.includes('settings') && /"lessMotion":\s*true/.test(localStorage.getItem(k) ?? '')), undefined, { timeout: 10_000 });
  await page.goto(`${base}/settings`);
  await page.getByTestId('settings-less-motion').waitFor({ timeout: 10_000 });
  check((await lessMotion()) === 'true', 'настройки: меньше движения — включено и после перезапуска');
  await page.getByTestId('settings-less-motion').click();
  await page.waitForFunction(() => Object.keys(localStorage).some(k => k.includes('settings') && /"lessMotion":\s*false/.test(localStorage.getItem(k) ?? '')), undefined, { timeout: 10_000 });
  await page.getByTestId('settings-vibration').click();
  await page.getByTestId('sound-3').click();
  await page.getByTestId('music-2').click();
  // размер текста: «Крупный» — шрифт в 1,3 раза больше; вернуть «Обычный»
  const fontOf = () => page.getByTestId('settings-about').locator('div[dir="auto"]').first().evaluate(el => parseFloat(getComputedStyle(el).fontSize));
  const normal = await fontOf();
  await page.getByTestId('text-size-2').click();
  const large = await fontOf();
  check(Math.abs(large / normal - 1.3) < 0.02, `настройки: размер текста «Крупный» — ${normal} → ${large} px`);
  await page.getByTestId('text-size-0').click();
  // тема (spec 2026-09-own-look): по умолчанию — как в телефоне, у сценария телефон светлый;
  // «Тёмная» меняет вид сразу, без перезапуска, и остаётся после перезапуска
  // кнопка — клавиша (часть 106): снаружи губа, цвет листа — у лица кнопки, первого вложенного блока
  const sheetBg = () => page.getByTestId('settings-about').evaluate(el => getComputedStyle(el.firstElementChild ?? el).backgroundColor);
  const LIGHT_CARD = 'rgb(255, 253, 248)';
  const DARK_CARD = 'rgb(21, 38, 42)';
  check((await page.getByTestId('theme-system').getAttribute('aria-checked')) === 'true' && (await sheetBg()) === LIGHT_CARD, `настройки: тема как в телефоне — светлая «Медкарта» (${await sheetBg()})`);
  await page.getByTestId('theme-dark').click();
  check((await sheetBg()) === DARK_CARD, `настройки: «Тёмная» — сразу тёмный «Монитор» (${await sheetBg()})`);
  await page.screenshot({ path: join(OUT, '10-settings-dark.png') });
  await page.goto(`${base}/settings`);
  await page.getByTestId('settings-about').waitFor({ timeout: 10_000 });
  check((await page.getByTestId('theme-dark').getAttribute('aria-checked')) === 'true' && (await sheetBg()) === DARK_CARD, 'настройки: тёмная тема — та же после перезапуска');
  await page.getByTestId('theme-system').click();
  check((await sheetBg()) === LIGHT_CARD, 'настройки: снова как в телефоне — светлая');
  {
    // телефон в тёмной теме — «как в телефоне» даёт тёмную без выбора в настройках
    const dark = await browser.newPage({ viewport: { width: 412, height: 915 }, colorScheme: 'dark' });
    await dark.goto(`${base}/settings`);
    await dark.getByTestId('settings-about').waitFor({ timeout: 30_000 });
    const bg = await dark.getByTestId('settings-about').evaluate(el => getComputedStyle(el.firstElementChild ?? el).backgroundColor);
    check(bg === DARK_CARD && (await dark.getByTestId('theme-system').getAttribute('aria-checked')) === 'true', `настройки: тёмный телефон — «Монитор» по умолчанию (${bg})`);
    await dark.close();
  }
  // отчёт об ошибке: весь текст виден, описание — первой строкой
  await page.getByTestId('settings-report').click();
  await page.getByTestId('report-text').waitFor({ timeout: 5000 });
  await page.getByTestId('report-description').fill('Проверка отчёта');
  const report = await text(page, 'report-text');
  check(report.startsWith('Проверка отчёта') && report.includes(`сборка ${JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo.android.versionCode}`) && report.includes('Практики нет'), `отчёт об ошибке: «${report.split('\n').slice(0, 5).join(' · ')}»`);
  await page.goto(`${base}/settings`);
  await page.getByTestId('settings-about').waitFor({ timeout: 10_000 });
  // режим разработчика (0.6.3, просьба владельца 17.10.2026): «Проверки на телефоне» в настройках скрыты, пока его не
  // включат семь касаний строки версии в «Об игре»; с третьего касания — сколько ещё; выключатель — в настройках
  check((await page.locator('[data-testid^="check-"]').count()) === 0 && (await page.getByTestId('settings-dev').count()) === 0,
    'настройки: «Проверки на телефоне» скрыты — режим разработчика выключен');
  await page.getByTestId('settings-about').click();
  await page.getByTestId('about-version').waitFor({ timeout: 5000 });
  const version = JSON.parse(readFileSync(join(ROOT, 'app.json'), 'utf8')).expo.version;
  check((await text(page, 'about-version')).includes(version), `«Об игре»: версия ${version}`);
  for (let i = 0; i < 3; i++) await page.getByTestId('about-version').click();
  const devHint = await text(page, 'about-dev');
  for (let i = 0; i < 4; i++) await page.getByTestId('about-version').click();
  const devOn = await text(page, 'about-dev');
  await page.goBack();
  await page.getByTestId('check-engine').waitFor({ timeout: 5000 });
  const devChecks = await page.locator('[data-testid^="check-"]').count();
  await page.getByTestId('settings-dev').click();
  await page.getByTestId('check-engine').waitFor({ state: 'detached', timeout: 5000 });
  check(devHint.startsWith('Ещё 4') && devHint.endsWith('откроется режим разработчика.') && devOn.startsWith('Режим разработчика включён') && devChecks === 6,
    `режим разработчика: «${devHint}» → «${devOn}»; в настройках — проверок: ${devChecks}, выключили — скрыты`);
  await page.getByTestId('settings-about').click();
  await page.getByTestId('about-version').waitFor({ timeout: 5000 });
  check((await text(page, 'about-disclaimer')).includes('112') && (await text(page, 'about-write')).includes('support@gornitsa.games'), '«Об игре»: полная оговорка, почта разработчика');
  // Свои темы и сторонние источники фона.
  const soundCredits = await text(page, 'about-sound');
  check(['Свет в окнах', 'Тихий кабинет', 'До обхода', 'OpenAI Sound', 'Kenney', 'Ed Visoso', 'Cloud16 Films'].every(s => soundCredits.includes(s)),
    '«Об игре»: авторы музыки и звуков, с 0.6.6 — и записей голосов и телефона');
  // студия по брендбуку (ADR 0017, 0.5.3): знак со строкой «Игра студии „Горница“», внизу — полоса-рушник во всю ширину листа
  const studio = page.getByTestId('about-studio');
  const band = await page.getByTestId('about-rushnik').boundingBox();
  const aboutCard = await page.getByTestId('about-version').boundingBox();
  check((await studio.getAttribute('aria-label')) === 'Игра студии «Горница»' && (await studio.locator('canvas').count()) === 1
    && !!band && !!aboutCard && band.height >= 40 && band.width > 0.8 * aboutCard.width, `«Об игре»: знак студии и рушник — ${band ? `${Math.round(band.width)} × ${Math.round(band.height)}` : 'нет'}`);
  await page.screenshot({ path: join(OUT, '10-about.png'), fullPage: true });
  await page.getByTestId('about-sources').click();
  await page.getByTestId('source').first().waitFor({ timeout: 5000 });
  const sources = await page.getByTestId('source').count();
  check(sources > 50, `«Об игре»: источники медицинской базы — ${sources}`);
  // лицензии открытых компонентов (spec 2026-10-licenses, 0.5.6): шрифты, код JS, библиотеки Android и, с 0.6.6, записи
  // звуков; строка Skia раскрывается текстом лицензии
  await page.goBack();
  await page.getByTestId('about-licenses').click();
  await page.getByTestId('licenses-android').waitFor({ timeout: 5000 });
  const licenseList = JSON.parse(readFileSync(join(ROOT, 'src/licenses/licenses.json'), 'utf8'));
  const skia = licenseList.groups.find((g: { key: string }) => g.key === 'android').items.findIndex((i: { name: string }) => i.name === 'Skia');
  const rows = await page.locator('[data-testid^="license-"]:not([data-testid$="-text"])').count();
  await page.getByTestId(`license-android-${skia}`).click();
  const skiaText = await text(page, `license-android-${skia}-text`);
  check(rows > 100 && await page.getByTestId('licenses-fonts').isVisible() && await page.getByTestId('licenses-js').isVisible() && skiaText.includes('Google Inc.'),
    `«Об игре»: лицензии — ${rows} строк в четырёх разделах, у Skia — текст лицензии`);
  // записи звуков под CC BY (0.6.6, ADR 0019): автор и ссылка на запись видны в строке, текст — CC BY
  const soundsCard = await text(page, 'licenses-sounds');
  await page.getByTestId('license-sounds-1').click();
  const ccText = await text(page, 'license-sounds-1-text');
  check(soundsCard.includes('Ed Visoso') && soundsCard.includes('Cloud16 Films') && soundsCard.includes('https://archive.org/details/aporee_66705_77139')
    && soundsCard.includes('https://archive.org/details/yellow-ae-80') && ccText.includes('Attribution 4.0 International'),
    '«Об игре»: лицензии — раздел «Звуки»: голоса Ed Visoso и телефон Cloud16 Films со ссылками, у телефона — текст CC BY 4.0 (смотреть 10-licenses-sounds.png)');
  await page.getByTestId('license-sounds-1').click();
  await page.getByTestId('licenses-sounds').screenshot({ path: join(OUT, '10-licenses-sounds.png') });

  // энциклопедия: оговорка вверху; раздел → статья → ссылка в статью обследования; поиск
  await page.goto(base);
  await page.getByTestId('menu-encyclopedia').click();
  await page.getByTestId('enc-section-conditions').waitFor({ timeout: 10_000 });
  check(await page.getByTestId('enc-disclaimer').isVisible(), 'энциклопедия: оговорка вверху раздела');
  await page.screenshot({ path: join(OUT, '11-encyclopedia.png') });
  await page.getByTestId('enc-section-conditions').click();
  await visible(page, 'enc-item-cond.pneumonia_cap').click();
  await visible(page, 'enc-article-title').waitFor({ timeout: 5000 });
  const blocks = await visible(page, 'enc-block-signs').count() + await visible(page, 'enc-block-confirm').count()
    + await visible(page, 'enc-block-similar').count() + await visible(page, 'enc-block-treatment').count() + await visible(page, 'enc-block-sources').count();
  check((await visibleText(page, 'enc-article-title')) === 'Внебольничная пневмония' && blocks === 5, 'энциклопедия: статья болезни — признаки, как подтвердить, с чем спутать, лечение, источники');
  await page.screenshot({ path: join(OUT, '11-article.png'), fullPage: true });
  await visible(page, 'enc-link-exam.xray_chest').first().click();
  await visible(page, 'enc-block-confirms').waitFor({ timeout: 5000 });
  check((await visibleText(page, 'enc-article-title')) === 'Рентгенография органов грудной клетки' && (await visible(page, 'enc-link-cond.pneumonia_cap').count()) > 0,
    'энциклопедия: ссылка ведёт в статью обследования, а оттуда — обратно к болезни');
  // больница: у обследования — где делают; у помещения — что здесь делают и что нужно
  await visible(page, 'enc-link-room.xray').first().click();
  await visible(page, 'enc-block-needs').waitFor({ timeout: 5000 });
  check((await visibleText(page, 'enc-article-title')) === 'Рентген-кабинет' && (await visible(page, 'enc-link-role.radiologist').count()) > 0
    && (await visible(page, 'enc-link-eq.xray_digital').count()) > 0, 'энциклопедия: из обследования — в помещение, где его делают: кто нужен и какие аппараты');
  await page.screenshot({ path: join(OUT, '11-room.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia`);
  await page.getByTestId('enc-section-hospital').click();
  await visible(page, 'enc-item-eq.immuno_analyzer').waitFor({ timeout: 5000 });
  check((await visible(page, 'enc-item-room.lab').count()) > 0 && (await visible(page, 'enc-item-role.lab_tech').count()) > 0,
    'энциклопедия: раздел «Больница» — помещения, аппараты, должности');
  await page.goto(`${base}/encyclopedia`);
  await page.getByTestId('enc-section-tips').click();
  await visible(page, 'enc-item-tip.strep').click();
  await visible(page, 'enc-link-exam.strep_rapid').waitFor({ timeout: 5000 });
  check((await visibleText(page, 'enc-article-title')) === 'Горло и антибиотик', 'энциклопедия: раздел «Подсказки» — совет наставника со ссылкой на экспресс-тест');
  await page.goto(`${base}/encyclopedia`);
  await page.getByTestId('enc-search').fill('подъем сегмента');
  await page.getByTestId('enc-item-ecg.st_elevation').waitFor({ timeout: 5000 });
  check(await page.getByTestId('enc-item-ecg.st_elevation').isVisible(), 'энциклопедия: поиск — «подъем» находит «подъём»');

  // П3: движок в V8 даёт тот же отпечаток, что в Bun
  await page.goto(`${base}/spikes/engine`);
  await page.getByTestId('engine-run').click();
  await page.getByTestId('engine-hash').waitFor({ timeout: 60_000 });
  const hash = await text(page, 'engine-hash');
  check(hash === golden.hash, `П3: отпечаток тысячи пациентов в браузере (${hash}) совпадает с Bun (${golden.hash})`);
  await page.screenshot({ path: join(OUT, '02-engine.png') });

  // П2: карта рисуется и считает кадры
  await page.goto(`${base}/spikes/map`);
  // Начальная надпись 0/0 видна ещё до первого отчёта рендерера.
  // Ждём измерения по времени кадра, а сам FPS проверяем независимо ниже.
  await page.getByTestId('map-fps').filter({ hasText: /худший кадр [1-9]\d*\s*мс/ }).waitFor({ timeout: 15_000 });
  const fps = await text(page, 'map-fps');
  check(/[1-9]\d*\u00a0кадр/.test(fps), `П2: карта рисуется — ${fps}`);
  await page.mouse.click(120, 420);
  await page.waitForTimeout(300);
  const picked = await text(page, 'map-picked');
  check(/клетка \d+, \d+/.test(picked), `П2: касание переводится в клетку — ${picked}`);
  await page.screenshot({ path: join(OUT, '03-map.png') });

  // П4: приём пациента
  await page.goto(`${base}/spikes/patient`);
  await page.getByTestId('exam-exam.ask_complaints').waitFor({ timeout: 30_000 });
  await page.screenshot({ path: join(OUT, '04-patient-start.png') });
  // новый пациент — с «Спросить» (0.6.0): вопросы внизу, над вкладками; долгое касание вопроса — «Что это?», вопрос не
  // задан
  check((await page.getByTestId('tab-ask').getAttribute('aria-selected')) === 'true', 'П4: новый пациент — с вкладки «Спросить»');
  await page.getByTestId('exam-exam.ask_onset').click({ delay: 900 });
  await page.getByTestId('term-sheet').waitFor({ timeout: 5000 });
  check((await page.getByTestId('done-exam.ask_onset').count()) === 0 && (await text(page, 'term-sheet')).includes('Как началась болезнь'),
    'П4: долгое касание вопроса — «Что это?», а не ответ');
  await page.getByTestId('term-sheet-close').click();
  await page.getByTestId('term-sheet').waitFor({ state: 'detached', timeout: 5000 });
  // «Осмотреть» — фигурой (0.6.0): на точке места — сколько осмотров осталось; касание открывает осмотры места
  await tab(page, 'examine');
  await page.getByTestId('body-map').waitFor({ timeout: 5000 });
  const chestLabel = (await page.getByTestId('body-chest').getAttribute('aria-label')) ?? '';
  const legsBox = await page.getByTestId('body-legs').boundingBox();
  const tabsTop = (await page.getByTestId('tab-examine').boundingBox())?.y ?? 0;
  check(/^Грудь: осмотров — [1-9]/.test(chestLabel) && (await page.getByTestId('body-whole').count()) === 1 && (await page.getByTestId('body-bedside').count()) === 1
    && legsBox !== null && legsBox.y + legsBox.height <= tabsTop,
    `П4: «Осмотреть» — фигура с местами («${chestLabel}»), «Весь больной», «У постели»; ноги — над вкладками, без прокрутки`);
  await page.screenshot({ path: join(OUT, '04-examine.png') });
  await openPlace(page, 'exam.lung_auscultation');
  check(await page.getByTestId('body-panel').isVisible() && (await page.getByTestId('exam-exam.lung_auscultation').count()) === 1
    && (await page.getByTestId('exam-exam.vitals').count()) === 0, 'П4: касание «Груди» — панель с осмотрами груди, приборов у постели в ней нет');
  // «Что это?» у обследования
  await page.getByTestId('exam-exam.lung_auscultation-info').click();
  await page.getByTestId('term-sheet').waitFor({ timeout: 5000 });
  // innerText учитывает text-transform: заголовки справки — прописными
  check((await page.getByTestId('term-sheet').innerText()).toLowerCase().includes('что проверяет'), 'П4: «Что это?» объясняет обследование');
  await page.waitForTimeout(600); // карточка выезжает снизу
  await page.screenshot({ path: join(OUT, '04-term.png') });
  // «Подробнее» — полная статья энциклопедии; «назад» — обратно в карту, справка закрыта
  const sheet = await page.getByTestId('term-sheet').innerText();
  await page.getByTestId('term-sheet-more').click();
  await visible(page, 'enc-article-title').waitFor({ timeout: 5000 });
  const termArticle = await visibleText(page, 'enc-article-title');
  check(sheet.includes(termArticle), `П4: «Подробнее» в «Что это?» — статья «${termArticle}»`);
  await page.goBack();
  await page.getByTestId('exam-exam.lung_auscultation').waitFor({ timeout: 5000 });
  check((await page.getByTestId('term-sheet').count()) === 0, 'П4: из статьи «назад» — в карту пациента, на ту же вкладку «Осмотреть», место открыто');
  // беседа (0.6.0): вопрос врача живой речью — реплика пациента; заданный вопрос уходит из списка внизу
  await tab(page, 'ask');
  await page.getByTestId('exam-exam.ask_complaints').click();
  await page.getByTestId('done-exam.ask_complaints').waitFor({ timeout: 5000 });
  const asked = await text(page, 'done-exam.ask_complaints');
  check(asked.includes('Кашель, насморк, температура?') && asked.split('\n').length > 2 && (await page.getByTestId('exam-exam.ask_complaints').count()) === 0,
    `П4: беседа — вопрос и ответ пациента: «${asked.replace(/\n/g, ' · ')}»`);
  // ответ на осмотр — на виду (0.5.20, отзыв владельца 16.10.2026): в панели места, на месте кнопки; прокрутка на
  // Android места не держит — здесь так же, без удержания прокрутки браузером
  const noAnchor = await page.addStyleTag({ content: '* { overflow-anchor: none !important; }' });
  await examine(page, 'exam.lung_auscultation');
  await page.getByTestId('done-exam.lung_auscultation').waitFor({ timeout: 5000 });
  await page.waitForTimeout(1200);
  const heard = await page.getByTestId('done-exam.lung_auscultation').boundingBox();
  const panel = await page.getByTestId('body-panel').boundingBox();
  check(heard !== null && panel !== null && heard.y >= panel.y && heard.y + heard.height <= panel.y + panel.height + 1,
    `П4: ответ на выслушивание — на виду в панели места (${Math.round(heard?.y ?? -1)}–${Math.round((heard?.y ?? 0) + (heard?.height ?? 0))}, панель ${Math.round(panel?.y ?? -1)}–${Math.round((panel?.y ?? 0) + (panel?.height ?? 0))})`);
  const chestAfter = (await page.getByTestId('body-chest').getAttribute('aria-label')) ?? '';
  const left = (label: string) => Number(/осмотров — (\d+)/.exec(label)?.[1] ?? NaN);
  check(left(chestAfter) === left(chestLabel) - 1, `П4: на «Груди» после выслушивания осмотров на один меньше — «${chestAfter}»`);
  await page.screenshot({ path: join(OUT, '04-examine-chest.png') });
  await noAnchor.evaluate(el => el.remove());
  // новое — числом на «Карте»; там же — выделено (0.6.0)
  check(/^[1-9]\d*$/.test(await text(page, 'visit-card-count')), `П4: на вкладке «Карта» — число нового: ${await text(page, 'visit-card-count')}`);
  await tab(page, 'card');
  await page.getByTestId('visit-fresh').first().waitFor({ timeout: 5000 });
  check(await page.getByTestId('visit-fresh').first().isVisible(), `П4: новые результаты выделены — ${await text(page, 'visit-fresh-count')}`);
  await page.getByTestId('visit-fresh').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '04-fresh.png') });
  // значки строк (0.6.8, вопрос 49): в «Известно» — есть или нет у пациента, «неизвестно» в журнале не бывает
  const known = page.getByTestId('pane-card');
  const [present, absent, unknown] = [await known.getByTestId('ic-present').count(), await known.getByTestId('ic-absent').count(), await known.getByTestId('ic-unknown').count()];
  check(present + absent > 0 && unknown === 0, `П4: в «Известно» у строк значки — есть ${present}, нет ${absent}, неизвестно ${unknown}`);
  await examine(page, 'exam.vitals');
  // «Назначить» — бланком направления (0.6.0): разделы свёрнуты; отмеченное — внизу числом, суммой и сроком,
  // «Отправить» — разом; отправленное — со временем, когда будет
  await tab(page, 'order');
  const closed = await page.locator('[data-testid^="order-sec-"][aria-expanded="false"]').count();
  await mark(page, 'exam.xray_chest');
  await mark(page, 'exam.cbc');
  check((await page.getByTestId('exam-exam.cbc').getByTestId('ic-unknown').count()) === 1, 'П4: в бланке у не сделанного — значок «неизвестно»');
  const sum = await text(page, 'order-sum');
  const orderFree = (await text(page, 'order-free')).match(/\d{2}:\d{2}/)?.[0];
  const orderLast = (await text(page, 'order-last')).match(/\d{2}:\d{2}/)?.[0];
  check(closed >= 5 && /^Отмечено 2 · [\d\s]+₽$/.test(sum) && !!orderFree && !!orderLast && (await page.getByTestId('exam-exam.cbc').getAttribute('aria-checked')) === 'true',
    `П4: бланк направления — разделов свёрнуто ${closed}, «${sum}»`);
  await page.screenshot({ path: join(OUT, '04-referral.png') });
  await page.getByTestId('order-send').click();
  await page.getByTestId('done-exam.cbc').waitFor({ timeout: 5000 });
  check((await page.getByTestId('order-bar').count()) === 0 && (await text(page, 'done-exam.xray_chest')).includes('Будет в'),
    `П4: «Отправить» — назначено разом: «${(await text(page, 'done-exam.xray_chest')).replace(/\n/g, ' · ')}»`);
  const clockBefore = await text(page, 'visit-clock');
  check(!!orderFree && clockBefore.includes(orderFree) && !!orderLast && (await text(page, 'done-exam.cbc')).includes(orderLast),
    `П4: конец процедур ${orderFree}, последний ответ ${orderLast} совпали с прогнозом`);
  for (let i = 0; i < 5 && (await page.getByTestId('visit-wait').count()) > 0; i++) await page.getByTestId('visit-wait').click();
  const clockAfter = await text(page, 'visit-clock');
  check(clockBefore !== clockAfter, `П4: ожидание результатов двигает часы (${clockBefore} → ${clockAfter})`);
  // снимок — рисунком в результатах, а не только строками (0.0.10)
  await page.getByTestId('result-xray').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  check((await page.getByTestId('result-xray').count()) === 1 && (await page.getByTestId('result-xray').isVisible()), 'П4: рентген в карте — снимком');
  await page.screenshot({ path: join(OUT, '04-xray.png') });
  // снимок крупно (spec 2026-11-xray): касание открывает его на весь экран, на чёрном фоне; двойное касание приближает,
  // «Закрыть» возвращает в карту
  await page.getByTestId('done-exam.xray_chest').getByTestId('result-open').click();
  await page.getByTestId('viewer').waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);
  const viewerBox = await page.getByTestId('viewer-picture').boundingBox();
  check(viewerBox !== null && viewerBox.width >= 380 && (await page.getByTestId('viewer').innerText()).includes('правая сторона пациента'),
    `П4: снимок крупно — поле ${Math.round(viewerBox?.width ?? 0)} × ${Math.round(viewerBox?.height ?? 0)}, с меткой стороны`);
  await page.screenshot({ path: join(OUT, '04-xray-viewer.png') });
  await page.getByTestId('viewer-picture').dblclick({ position: { x: 120, y: 200 } });
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(OUT, '04-xray-viewer-zoom.png') });
  await page.getByTestId('viewer-close').click();
  await page.getByTestId('viewer').waitFor({ state: 'detached', timeout: 5000 });
  check((await page.getByTestId('viewer').count()) === 0 && (await page.getByTestId('result-xray').isVisible()), 'П4: «Закрыть» — снова карта со снимком');
  // обзорный снимок живота стоя — тоже рисунком (0.0.49): кадр выше, чем шире
  await order(page, 'exam.xray_abdomen');
  for (let i = 0; i < 5 && (await page.getByTestId('visit-wait').count()) > 0; i++) await page.getByTestId('visit-wait').click();
  await page.getByTestId('result-xray-abdomen').scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const abdBox = await page.getByTestId('result-xray-abdomen').boundingBox();
  check((await page.getByTestId('result-xray-abdomen').count()) === 1 && abdBox !== null && abdBox.height > abdBox.width,
    `П4: обзорный снимок живота в карте — рисунком ${Math.round(abdBox?.width ?? 0)} × ${Math.round(abdBox?.height ?? 0)}`);
  await page.screenshot({ path: join(OUT, '04-xray-abdomen.png') });
  await page.screenshot({ path: join(OUT, '04-patient-exams.png'), fullPage: true });
  // дифференциальный ряд (spec 2026-10-differential, 0.5.8): пневмония — поиском в ряд; в карточке — за, против, не
  // проверено и чем подтвердить; на экране решения «Ваш ряд» — первым. Ряд — на «Карте» (0.6.0), с 0.6.5 — в её части
  // «Гипотезы»: журнал и доска — порознь (вопрос 46)
  await tab(page, 'card');
  const resultsFirst = (await page.getByTestId('part-results').getAttribute('aria-selected')) === 'true';
  const resultsPane = await text(page, 'pane-card');
  const boardHidden = (await page.getByTestId('differential').count()) === 0;
  await part(page, 'board');
  const boardPane = await text(page, 'pane-card');
  // подписи карточек набраны прописными — сравнение без регистра
  check(resultsFirst && boardHidden && resultsPane.toLowerCase().includes('известно') && !boardPane.toLowerCase().includes('известно')
    && (await page.getByTestId('differential').count()) === 1,
    '«Карта»: две части — «Результаты» (журнал, по умолчанию) и «Гипотезы» (ряд)');
  await page.getByTestId('hyp-add').click();
  await page.getByTestId('hyp-search').fill('пневмон');
  await page.getByTestId('hyp-pick-cond.pneumonia_cap').click();
  await page.getByTestId('hyp-add-sheet-close').click();
  const hypRow = await text(page, 'hyp-cond.pneumonia_cap');
  // уверенность «Студента» — числом: «похоже у N из 10», а меньше половины десятой — «реже 1 из 10»
  check(/(похоже у \d+ из 10|реже 1 из 10) · за — \d+, против — \d+/.test(hypRow), `ряд гипотез: ${hypRow.replace(/\n/g, ' · ')}`);
  await page.getByTestId('hyp-cond.pneumonia_cap').click();
  await page.getByTestId('hyp-confirm').waitFor({ timeout: 5000 });
  const hypConfirm = await text(page, 'hyp-confirm');
  const hypPro = await text(page, 'hyp-pro');
  check(hypConfirm.includes('— сделано') && hypPro.includes('из 10 с этой болезнью'), `карточка гипотезы: ${hypPro.split('\n')[1] ?? ''} · ${hypConfirm.replace(/\n/g, ' · ')}`);
  // значки доводов (0.6.8): за — «есть»; не проверено — только «неизвестно»; снимок сделан — не «неизвестно»
  const marks = (id: string, state: string) => page.getByTestId(id).getByTestId(`ic-${state}`).count();
  const allUnchecked = await page.getByTestId('hyp-unchecked').locator('[data-testid^="ic-"]').count();
  check((await marks('hyp-pro', 'present')) > 0 && (await marks('hyp-unchecked', 'unknown')) === allUnchecked && (await marks('hyp-confirm', 'unknown')) === 0,
    `карточка гипотезы: значки — за «есть» ${await marks('hyp-pro', 'present')}, не проверено «неизвестно» ${allUnchecked}`);
  // лист поиска ещё уезжает вниз — снимок после его анимации
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '04-hypothesis.png'), fullPage: true });
  await page.getByTestId('hyp-sheet-close').click();
  // вкладки внизу (0.6.0): «Карта · Спросить · Осмотреть · Назначить», «Решение» — рядом, отдельным экраном в два шага
  check((await page.locator('[role="tab"][data-testid^="tab-"]').count()) === 4 && (await page.getByTestId('visit-decide').isVisible()), 'П4: четыре вкладки внизу, «Решение» — рядом');
  await page.getByTestId('visit-decide').click();
  await page.getByTestId('dx-cond.pneumonia_cap').waitFor({ timeout: 5000 });
  check((await page.getByTestId('row-cond.pneumonia_cap').count()) === 1, 'решение: «Ваш ряд» — пневмония из ряда гипотез');
  check(await page.getByTestId('decision-to-plan').isDisabled(), 'решение, шаг 1: без диагноза дальше не пройти');
  await page.getByTestId('dx-cond.pneumonia_cap').click();
  await page.screenshot({ path: join(OUT, '05-decision-diagnosis.png') });
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('tx-tx.amoxicillin').waitFor({ timeout: 5000 });
  check((await text(page, 'decision-diagnosis')).includes('Внебольничная пневмония'), 'решение, шаг 2: выбранный диагноз виден над лечением');
  // лечение — листом назначений (вопросы 34 и 45): сверху — выбор при диагнозе, и нужное, и лишнее; остальное — группами,
  // свёрнуто, с поиском по названию; галочки
  const txClosed = await page.locator('[data-testid^="tx-sec-"][aria-expanded="false"]').count();
  check((await text(page, 'tx-suggested')).includes('Амоксициллин') && (await page.getByTestId('tx-tx.thrombolysis').count()) === 0 && txClosed >= 3
    && (await page.getByTestId('tx-tx.amoxicillin').getAttribute('role')) === 'checkbox',
    `решение, шаг 2: лист назначений — сверху выбор при пневмонии, групп свёрнуто ${txClosed}`);
  // часть 101 (вопрос 68): выбор при диагнозе — группами в порядке всего листа, антибиотики — своей группой
  const topGroups = await page.getByTestId('tx-suggested').locator('[data-testid^="tx-top-"]').evaluateAll(xs => xs.map(x => x.getAttribute('data-testid')));
  // вопрос 73 (#215, вариант 2): антибиотики — не первой группой, сначала режим и то, что облегчает
  check(topGroups.length >= 2 && topGroups.indexOf('tx-top-antibiotics') > 0 && (await page.getByTestId('tx-top-antibiotics').locator('[data-testid="tx-tx.amoxicillin"]').count()) === 1,
    `решение, шаг 2: выбор при диагнозе — группами: ${topGroups.join(', ')}`);
  await page.getByTestId('tx-search').fill('тромбол');
  check((await page.getByTestId('tx-tx.thrombolysis').count()) === 1 && (await page.getByTestId('tx-tx.cast_splint').count()) === 0,
    'решение, шаг 2: поиск «тромбол» — тромболизис есть, гипса нет');
  // тромболизис (часть 39а) — только лежащему под монитором: в кабинете кнопка серая, причина под названием
  check(await page.getByTestId('tx-tx.thrombolysis').isDisabled() && (await text(page, 'tx-tx.thrombolysis')).includes('У постели нет монитора с дефибриллятором'),
    'решение в кабинете: «Тромболизис при инфаркте» серый — у постели нет монитора с дефибриллятором');
  check(await clearField(page, 'tx-search', () => page.getByTestId('tx-suggested').isVisible()), 'решение, шаг 2: поиск очищен — лист назначений снова полный');
  await page.getByTestId('tx-tx.amoxicillin').click();
  await page.getByTestId('setting-home').click();
  check((await page.getByTestId('tx-tx.amoxicillin').getAttribute('aria-checked')) === 'true' && (await page.getByTestId('setting-home').getAttribute('aria-checked')) === 'true'
    && (await text(page, 'tx-sec-suggested')).includes('назначено 1'), 'решение, шаг 2: амоксициллин отмечен, место — дома, у группы — «назначено 1»');
  check((await page.getByTestId('tx-tx.amoxicillin').getByTestId('ic-chosen').count()) === 1 && (await page.getByTestId('tx-suggested').getByTestId('ic-off').count()) > 0,
    'решение, шаг 2: у назначенного — значок цветом выбора, у остального — серым');
  await page.screenshot({ path: join(OUT, '05-decision-plan.png') });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 5000 });
  const truth = await text(page, 'visit-truth');
  check(truth.startsWith('На самом деле:'), `П4: разбор показывает правду — ${truth}`);
  const outcome = await text(page, 'visit-outcome');
  const overall = await text(page, 'visit-overall');
  check(outcome.length > 0 && /^[ABCD]$/.test(overall), `этап 2: исход и оценка случая — «${outcome}», итог ${overall}`);
  await page.screenshot({ path: join(OUT, '05-outcome.png') });
  // разбор → энциклопедия: статья о том, что было на самом деле; поставленное — тоже
  check(await page.getByTestId('visit-chosen-article').isVisible(), 'разбор: ошибся — есть статья и о поставленном диагнозе');
  await page.getByTestId('visit-truth-article').click();
  await visible(page, 'enc-article-title').waitFor({ timeout: 5000 });
  const truthArticle = await visibleText(page, 'enc-article-title');
  check(truth.includes(truthArticle), `разбор → энциклопедия: статья «${truthArticle}»`);
  await page.goBack();
  await page.getByTestId('visit-next').waitFor({ timeout: 5000 });
  await page.getByTestId('visit-next').click();
  await page.getByTestId('exam-exam.ask_complaints').waitFor({ timeout: 5000 });
  check((await page.getByTestId('tab-ask').getAttribute('aria-selected')) === 'true', 'П4: у следующего пациента открыта вкладка «Спросить»');

  // П5: снимки, ЭКГ, портреты; с 0.0.34 — срезы головы на КТ и МРТ (spec 2026-09-ct-mri-ultrasound)
  await page.goto(`${base}/spikes/imaging`);
  // нарисован ли холст: неподвижный рисунок в вебе копируется в 2D-холст (без своего контекста
  // WebGL) — посередине непрозрачный пиксель; холст, потерявший контекст, пуст
  const drawn = async (selector: string) => page.locator(selector).evaluateAll(els => els.map(el => {
    const c = el as HTMLCanvasElement;
    const d = c.getContext('2d')?.getImageData(Math.floor(c.width / 2), Math.floor(c.height / 2), 1, 1).data;
    return d !== undefined && d[3] === 255;
  }));
  // рисунков на экране больше сорока, в вебе каждый рисует CanvasKit в главном потоке — снимок
  // экрана ждёт кадра, которого до конца рисования нет (с 0.2.0 снимков груди на семь больше, и
  // под нагрузкой на всё уходило за 30 с): сначала ждём, пока нарисованы все
  const allDrawn = async (ms: number) => {
    await page.waitForTimeout(2500);
    for (const until = Date.now() + ms; Date.now() < until;) {
      const all = await drawn('canvas');
      if (all.length > 0 && all.every(Boolean)) return;
      await page.waitForTimeout(500);
    }
  };
  await allDrawn(90_000);
  await page.screenshot({ path: join(OUT, '06-imaging.png'), fullPage: true });
  check(true, 'П5: экран снимков открылся (смотреть 06-imaging.png)');
  // с частью 41в — и кровь в бороздах, и большая гематома со смещением: срезов головы 9
  const heads = await drawn('[data-testid^="head-ct-"] canvas, [data-testid^="head-mri-"] canvas');
  const us = await drawn('[data-testid^="us-"] canvas');
  const abd = await drawn('[data-testid^="abd-"] canvas');
  // снимок груди при травме (часть 32в): воздух, кровь, переломы рёбер; с частью 43а — и расширенное средостение, с
  // частью 43в — застой и отёк лёгких
  const chest = await drawn('[data-testid^="chest-"] canvas');
  // срез груди на КТ-ангиографии (часть 43а): без расслоения, тип A и тип B; с частью 43б — тромбоэмболия
  const ctChest = await drawn('[data-testid^="cta-chest-"] canvas');
  const allImages = await drawn('canvas');
  check(heads.length === 9 && heads.every(Boolean) && us.length === 17 && us.every(Boolean) && abd.length === 3 && abd.every(Boolean) && chest.length === 12 && chest.every(Boolean)
    && ctChest.length === 5 && ctChest.every(Boolean) && allImages.every(Boolean),
    `П5: срезы головы нарисованы — ${heads.filter(Boolean).length} из 9, УЗИ — ${us.filter(Boolean).length} из 17 (с венами и артерией ног, отёком почки), снимки живота — ${abd.filter(Boolean).length} из 3, груди — ${chest.filter(Boolean).length} из 12 (с туберкулёзом), срезы груди на КТ — ${ctChest.filter(Boolean).length} из 5; все рисунки экрана — ${allImages.filter(Boolean).length} из ${allImages.length} (смотреть 06-head-*.png, 06-us.png, 06-abdomen.png, 06-chest.png, 06-cta-chest.png)`);
  // ЭКГ в двенадцати отведениях (spec 2026-10-chapter-3, часть 36): ритмы, проведение, стенки инфаркта; с частью 56в
  // (spec 2026-10-chapter-4) — и удлинённый QT
  const ecg = await drawn('[data-testid^="ecg-"] canvas');
  check(ecg.length === 21 && ecg.every(Boolean), `П5: листы ЭКГ в двенадцати отведениях нарисованы — ${ecg.filter(Boolean).length} из 21 (смотреть 06-ecg-*.png)`);
  // ЭГДС (spec 2026-10-chapter-4, часть 53а-2): слизистая, дно язвы по Форресту, разрыв кардии, кровь без источника
  const egd = await drawn('[data-testid^="egd-"] canvas');
  check(egd.length === 12 && egd.every(Boolean), `П5: поле зрения ЭГДС нарисовано — ${egd.filter(Boolean).length} из 12 (смотреть 06-egd.png)`);
  // МРТ поясничного отдела (spec 2026-10-chapter-4, часть 58а): без грыж, грыжи разного размера, перекрытый канал
  const spine = await drawn('[data-testid^="spine-"] canvas');
  check(spine.length === 5 && spine.every(Boolean), `П5: срезы позвоночника на МРТ нарисованы — ${spine.filter(Boolean).length} из 5 (смотреть 06-spine.png)`);
  for (const id of ['head-ct', 'head-mri', 'us', 'abdomen', 'chest', 'cta-chest', 'egd', 'spine']) {
    await page.getByTestId(id).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.getByTestId(id).screenshot({ path: join(OUT, `06-${id}.png`) });
  }
  // карточка ЭКГ — 19 листов, выше окна отрисовки браузера: целиком снимок выходит пустым (0.3.1),
  // поэтому — по листу
  for (const id of ['ecg-inferior', 'ecg-af', 'ecg-avb3', 'ecg-lbbb']) {
    await page.getByTestId(id).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.getByTestId(id).screenshot({ path: join(OUT, `06-${id}.png`) });
  }

  // П7: рентген костей кодом (spec 2026-09-chapter-2, часть 31): у каждого вида — норма и переломы
  await page.goto(`${base}/spikes/bones`);
  await allDrawn(60_000);
  const bones = await drawn('[data-testid^="bone-"] canvas');
  check(bones.length === 20 && bones.every(Boolean), `П7: рентген костей нарисован — ${bones.filter(Boolean).length} из 20 (смотреть 06-bones-*.png)`);
  for (const view of ['wrist', 'ankle', 'knee', 'foot', 'hip', 'clavicle', 'ribs']) {
    await page.getByTestId(`bones-${view}`).scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.getByTestId(`bones-${view}`).screenshot({ path: join(OUT, `06-bones-${view}.png`) });
  }

  // П6: сохранение с копией и откат
  await page.goto(`${base}/spikes/save`);
  await page.getByTestId('save-save').click();
  await page.waitForTimeout(500);
  await page.getByTestId('save-save').click();
  await page.waitForTimeout(500);
  const saved = await text(page, 'save-status');
  check(/Записано \d+\u00a0КБ/.test(saved), `П6: ${saved}`);
  await page.getByTestId('save-load').click();
  await page.waitForTimeout(300);
  check((await text(page, 'save-status')).includes('текущий файл'), 'П6: читается текущий файл');
  await page.getByTestId('save-corrupt').click();
  await page.waitForTimeout(500);
  check((await text(page, 'save-status')).includes('предыдущая копия'), 'П6: испорченный файл — читается предыдущая копия');
  await page.screenshot({ path: join(OUT, '07-save.png') });

  // Этап 2: смена — часы на карте, приём, «отпустить ждать результатов», итог, продолжение
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-shift').click();
  await page.getByTestId('shift-start').waitFor({ timeout: 15_000 });
  // сложность выбирают при начале практики; по умолчанию — «Студент» с подсказками
  check((await page.getByTestId('difficulty-student').getAttribute('aria-selected')) === 'true' && (await text(page, 'difficulty-text')).startsWith('Подсказки'), 'смена: сложность по умолчанию — «Студент»');
  // «Практикант» (spec 2026-10-trainee) — первым, самый простой; подпись — его
  await page.getByTestId('difficulty-trainee').click();
  check((await text(page, 'difficulty-text')).startsWith('Как «Студент»'), `смена: «Практикант» — «${(await text(page, 'difficulty-text')).slice(0, 80)}»`);
  // «Ординатор» (0.5.8) — четвёртая вкладка, между «Студентом» и «Врачом»
  await page.getByTestId('difficulty-resident').click();
  check((await text(page, 'difficulty-text')).includes('уверенность словами'), `смена: «Ординатор» — «${(await text(page, 'difficulty-text')).slice(0, 80)}»`);
  await page.getByTestId('difficulty-student').click();
  await page.getByTestId('shift-start').click();
  // в очереди никого — «промотать до следующего» (отзыв на 0.0.7: ждали 40 секунд)
  const skipped = await skipToFirst(page);
  const opened = await text(page, 'shift-clock');
  check(/^\d\d:\d\d$/.test(opened) && (!skipped || opened > '08:00'), `смена: «промотать до следующего» — пришёл первый (${opened})`);
  await page.getByTestId('tab-x4').click();
  await page.waitForTimeout(1500);
  const ticking = await text(page, 'shift-clock');
  check(ticking > opened, `смена: часы идут, пока в кабинете никого (${opened} → ${ticking})`);
  // пришедший сначала оформляется — строкой внизу очереди, без «Пригласить»; в очереди врача — когда прошёл медсестру
  // (spec 2026-10-clinic-flow, замечания владельца 24.10.2026)
  const intakeRows = page.locator('[data-testid^="intake-"]');
  check(await runClockUntil(page, async () => (await intakeRows.count()) > 0), 'смена: пришедший оформляется — строкой внизу очереди');
  const intakeId = ((await intakeRows.first().getAttribute('data-testid')) ?? '').slice('intake-'.length);
  const intakeText = (await intakeRows.first().innerText()).trim();
  check(/ — (ждёт регистратуру|в регистратуре|ждёт медсестру|у медсестры)$/.test(intakeText) && (await page.getByTestId(`queue-${intakeId}`).count()) === 0, `смена: оформляется — «${intakeText}», в очереди врача его нет`);
  check(await runClockUntil(page, async () => (await page.getByTestId(`queue-${intakeId}`).count()) > 0), 'смена: прошёл регистратуру и медсестру — в очереди врача');
  // карта амбулатории над очередью: подпись для чтения с экрана — кто где
  const mapLabel = (await page.getByTestId('clinic-map').getAttribute('aria-label')) ?? '';
  check(await page.getByTestId('clinic-map').isVisible() && /В зале ожидания: [1-9]/.test(mapLabel), `смена: карта амбулатории — «${mapLabel}»`);
  // касание на карте — кто это: медсестра и зачем к ней идут
  const map = page.getByTestId('clinic-map');
  const cellPx = ((await map.boundingBox())?.width ?? 0) / CLINIC.grid.w;
  const tapCell = (c: readonly [number, number]) => map.click({ position: { x: (c[0] + 0.5) * cellPx, y: (c[1] + 0.5) * cellPx } });
  await tapCell(CLINIC.staff.find(x => x.role === 'nurse')!.cell);
  await page.getByTestId('map-who').waitFor({ timeout: 5_000 });
  const nurseWho = await text(page, 'map-who');
  check(nurseWho.includes('Медсестра доврачебного кабинета') && nurseWho.includes('давление'), `смена: касание на карте — «${nurseWho.replace(/\n/g, ' · ')}»`);
  // первые пришедшие доходят до стойки, до медсестры и садятся в зале — тогда их и касаемся;
  // на какой стул сел первый, зависит от зерна смены: перебираем стулья по кругу
  let seatedWho = '';
  for (let i = 0; i < 120 && !seatedWho.includes('Ждёт приёма'); i++) {
    // пришёл срочный — смена на автопаузе (зерно смены — от времени запуска): дальше на ×4,
    // иначе остальные так и стоят у стойки и медсестры
    if ((await page.getByTestId('tab-x4').getAttribute('aria-selected')) !== 'true') await page.getByTestId('tab-x4').click();
    await tapCell(CLINIC.seats[i % CLINIC.seats.length]);
    await page.waitForTimeout(200);
    seatedWho = (await page.getByTestId('map-who').count()) > 0 ? await text(page, 'map-who') : '';
  }
  check(seatedWho.includes('Ждёт приёма') && (await page.getByTestId('map-invite').isVisible()), `смена: коснулись ждущего в зале — «${seatedWho.replace(/\n/g, ' · ')}»`);
  // значок у вашего кабинета — сколько ждут вас (spec 2026-09-living-map, часть 23)
  const officeSign = (await page.getByTestId(`sign-${CLINIC.mine}`).getAttribute('aria-label')) ?? '';
  check(/^Ждут: [1-9]\d*$/.test(officeSign), `смена: значок очереди у кабинета — «${officeSign}»`);
  await page.screenshot({ path: join(OUT, '08-shift-queue.png') });
  // «Пригласить» — он идёт в кабинет, карта пациента открывается, когда вошёл
  const invited = Date.now();
  await page.getByTestId('map-invite').click();
  await page.getByTestId('exam-exam.ask_complaints').waitFor({ timeout: 10_000 });
  const walked = Date.now() - invited;
  check(walked > 800, `смена: приглашённый дошёл до кабинета — карта пациента через ${walked} мс`);
  // кем работает — под именем, с регистратуры (0.5.10)
  const job = await visibleText(page, 'visit-job');
  check(/^[А-ЯЁ][а-яё]+( [а-яё]+)?$/.test(job), `смена: в карте пациента — профессия «${job}»`);
  // «Похоже на» — полосой под шапкой с любой вкладки, в ряд — на «Карте» (0.6.0)
  check((await text(page, 'likely-strip')).startsWith('Похоже на'), `смена: «Похоже на» — полосой: ${(await text(page, 'likely-strip')).replace(/\n/g, ' ')}`);
  await part(page, 'board');
  const likely = page.locator('[data-testid^="likely-cond."]');
  check((await likely.count()) > 0 && (await likely.first().innerText()).includes('из 10 похожих пациентов'), `смена: «Студент» — «Похоже на»: ${(await likely.first().innerText()).trim()}`);
  // из «Похоже на» — в ряд гипотез (0.5.8)
  const firstLikely = ((await likely.first().getAttribute('data-testid')) ?? '').slice('likely-'.length);
  await page.getByTestId(`likely-add-${firstLikely}`).click();
  check((await page.getByTestId(`hyp-${firstLikely}`).count()) === 1 && (await text(page, `likely-add-${firstLikely}`)) === '✓ в ряду', `смена: из «Похоже на» в ряд — ${firstLikely}`);
  // «Обновить гипотезы» (часть 105): в ряду — то, чего нет в «Похоже на»; кнопка убирает его, из «Похоже на» — остаётся
  const likelyIds = (await likely.evaluateAll(els => els.map(e => e.getAttribute('data-testid') ?? ''))).map(x => x.slice('likely-'.length));
  check((await page.getByTestId('hyp-refresh').count()) === 0, 'смена: ряд — только из «Похоже на», обновлять нечего — кнопки нет');
  await page.getByTestId('hyp-add').click();
  const picks = await page.locator('[data-testid^="hyp-pick-"]').evaluateAll(els => els.map(e => (e.getAttribute('data-testid') ?? '').slice('hyp-pick-'.length)));
  const outsider = picks.find(id => !likelyIds.includes(id))!;
  await page.getByTestId(`hyp-pick-${outsider}`).click();
  await page.getByTestId('hyp-add-sheet-close').click();
  const refreshHint = await text(page, 'hyp-refresh');
  await page.getByTestId('hyp-refresh').click();
  check(refreshHint.startsWith('Обновить гипотезы') && refreshHint.includes('чего больше нет в «Похоже на»') && (await page.getByTestId(`hyp-${outsider}`).count()) === 0
    && (await page.getByTestId(`hyp-${firstLikely}`).count()) === 1 && (await page.getByTestId('hyp-refresh').count()) === 0,
    `смена: «Обновить гипотезы» — ${outsider} убран, ${firstLikely} остался (${refreshHint.replace(/\n/g, ' · ')})`);
  // полоса «Похоже на» закрывается у этого пациента (часть 105); на доске «Похоже на» остаётся
  await page.getByTestId('likely-close').click();
  check((await page.getByTestId('likely-strip').count()) === 0 && (await likely.count()) > 0, 'смена: полоса «Похоже на» закрыта, на доске — на месте');
  await part(page, 'results');
  const roomClock = await text(page, 'visit-clock');
  await page.waitForTimeout(1500);
  check((await text(page, 'visit-clock')) === roomClock, 'смена: в кабинете часы идут только делами');
  await tab(page, 'ask');
  await page.getByTestId('exam-exam.ask_complaints').click();
  // кабинета УЗИ в амбулатории нет (часть 29): обследование серым, с причиной
  await showOrder(page, 'exam.us_abdomen');
  const usHere = page.getByTestId('exam-exam.us_abdomen');
  check(await usHere.isDisabled() && (await usHere.innerText()).includes('нет кабинета УЗИ'), `смена: УЗИ в амбулатории — «${(await usHere.innerText()).replace(/\n/g, ' · ')}»`);
  await order(page, 'exam.cbc');
  await page.screenshot({ path: join(OUT, '08-shift-card.png') });
  // «Подождать» — сколько минут (замечание владельца 24.10.2026: ожидание шло, а цена его не была видна)
  const waitLabel = await text(page, 'visit-wait');
  check(/^Подождать \d+\sмин$/.test(waitLabel), `смена: «Подождать» — с минутами: «${waitLabel}»`);
  await page.getByTestId('visit-send-away').click();
  await page.getByTestId('shift-clock').waitFor({ timeout: 10_000 });
  check((await page.locator('[data-testid^="away-"]').count()) === 1, 'смена: отпущенный ждать результатов — «на обследованиях»');
  const back = page.locator('[data-testid^="queue-"]').filter({ hasText: 'с результатами' });
  check(await runClockUntil(page, async () => (await back.count()) > 0), 'смена: результаты готовы — пациент снова в очереди');
  // у вашего кабинета на карте — лист с числом вернувшихся с результатами (spec 2026-10-code-blue, вопрос 51)
  const backSign = page.locator('[data-testid^="sign-"][aria-label*="с результатами"]');
  const backLabel = (await backSign.count()) === 1 ? ((await backSign.first().getAttribute('aria-label')) ?? '') : '';
  check(/^Ждут: \d+, с результатами: 1$/.test(backLabel), `смена: у кабинета «пришёл результат» — «${backLabel}»`);
  await back.first().click();
  await page.getByTestId('visit-fresh').first().waitFor({ timeout: 10_000 });
  check(await page.getByTestId('visit-fresh').first().isVisible(), 'смена: пришедшее без врача — «новое» при вызове');
  await page.getByTestId('visit-decide').click();
  // в амбулатории хирургии нет (часть 30): среди диагнозов — ни холецистита, ни панкреатита
  const surgicalHere = await page.locator('[data-testid="dx-cond.cholecystitis"], [data-testid="dx-cond.pancreatitis"], [data-testid="dx-cond.biliary_colic"]').count();
  check(surgicalHere === 0 && (await page.getByTestId('dx-cond.appendicitis').count()) === 1, `смена: в амбулатории хирургических диагнозов нет (${surgicalHere}), аппендицит — есть`);
  // Ранее сохранённое предположение остаётся в своём ряду. Если оно одно,
  // второго списка больше нет. Выбираем именно его после возврата с анализом.
  const savedDiagnosis = page.getByTestId(`row-${firstLikely}`);
  await savedDiagnosis.click();
  check((await page.getByTestId(`hint-${firstLikely}`).count()) === 0 && (await page.getByTestId(`dx-${firstLikely}`).count()) === 1
    && (await savedDiagnosis.getAttribute('aria-checked')) === 'true' && (await page.locator('[role="radio"][aria-checked="true"]:visible').count()) === 1,
    'смена: возвращённый пациент, сохранённый вариант диагноза и одна отметка');
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-home').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  check((await text(page, 'visit-outcome')).includes('итогах следующих дней'), 'смена: исход «домой» — в итогах следующих дней');
  const gotNow = (await text(page, 'visit-achievements')).split('\n');
  check(gotNow.includes('Достижение: «Первый пациент»'), `смена: первый приём — на итоге ${gotNow.join(' · ')}`);
  await page.screenshot({ path: join(OUT, '08-shift-outcome.png') });
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('shift-counts').waitFor({ timeout: 10_000 });
  check((await text(page, 'shift-counts')).startsWith('Принято: 1'), `смена: приём засчитан — ${await text(page, 'shift-counts')}`);
  await page.goto(base);
  await page.getByTestId('menu-continue').waitFor({ timeout: 10_000 });
  const hint = await text(page, 'menu-continue');
  check(hint.includes('день 1'), `смена: сохранена, в меню — «Продолжить: ${hint.split('\n').pop()}»`);
  // профиль: приём — в практике и в архиве; из архива — тот же разбор; в энциклопедии — «встречалось»
  await page.getByTestId('menu-profile').click();
  await page.getByTestId('profile-name').waitFor({ timeout: 5000 });
  // итоги (0.6.2) — плитками: подпись и цифра
  const cases = (await text(page, 'kpi-cases')).split('\n');
  const archived = page.locator('[data-testid^="archive-"]');
  check((await text(page, 'profile-name')) === 'Анна Петрова' && cases.join(': ') === 'Принято: 1' && (await archived.count()) === 1,
    `профиль: «${cases.join(': ')}», в архиве — ${await archived.count()}`);
  const minutes = (await text(page, 'kpi-minutes')).split('\n');
  check((await text(page, 'profile-rank')) === 'Интерн' && minutes[0] === 'В среднем на приём' && /^\d+\s?мин$/.test(minutes[1] ?? ''),
    `профиль: звание «${await text(page, 'profile-rank')}», ${minutes.join(' — ')}`);
  // итог диагноза — полосой с легендой: у единственного приёма вся полоса — одна часть
  const verdicts = (await page.locator('[data-testid^="profile-verdicts-"]').allInnerTexts()).map(l => l.trim().replace(/\n/g, ' '));
  check(verdicts.length === 3 && verdicts.filter(l => /1 · 100\s%$/.test(l)).length === 1, `профиль: диагнозы — ${verdicts.join('; ')}`);
  // специальности (spec 2026-10-skills, часть 75): после первого приёма — всё ещё первый уровень, умений нет
  const therapy = (await text(page, 'specialty-dept.therapy')).split('\n');
  const infectious = (await text(page, 'specialty-dept.infectious')).split('\n');
  check(therapy.slice(0, 2).join(' — ') === 'Терапия — уровень 1' && infectious.slice(0, 2).join(' — ') === 'Инфекционные болезни — уровень 1'
    && (await text(page, 'profile-skills-note')).startsWith('Новое умение действует со следующего дня'),
    `профиль: ${therapy.join(' · ')}; ${await text(page, 'profile-skills-note')}`);
  await page.screenshot({ path: join(OUT, '09-profile.png') });
  await archived.first().click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  check(await page.getByTestId('visit-truth').isVisible(), `профиль: приём из архива — ${await text(page, 'visit-truth')}`);
  await page.getByTestId('visit-truth-article').click();
  await visible(page, 'enc-practice').waitFor({ timeout: 10_000 });
  const practice = await visibleText(page, 'enc-practice');
  check(practice.startsWith('Встречалось в вашей практике: 1'), `энциклопедия: «${practice}»`);
  // достижения: у полученного — дата, у остальных — что нужно сделать
  await page.goto(`${base}/profile`);
  await page.getByTestId('profile-achievements').click();
  await page.getByTestId('achievements-count').waitFor({ timeout: 5000 });
  check((await text(page, 'achievement-ach.first_patient')).includes('Получено ') && (await text(page, 'achievement-ach.run_5')).includes('Поставить пять верных'),
    `профиль: достижения — ${await text(page, 'achievements-count')}, «Первый пациент» получено`);
  await page.screenshot({ path: join(OUT, '09-achievements.png'), fullPage: true });
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-shift').waitFor({ timeout: 10_000 });
  // начать заново — только после вопроса: сохранение одно
  await page.getByTestId('menu-shift').click();
  await page.getByTestId('restart-sheet').waitFor({ timeout: 5000 });
  await page.getByTestId('restart-sheet-close').click();
  await page.getByTestId('restart-sheet').waitFor({ state: 'detached', timeout: 5000 });
  check((await text(page, 'menu-shift')).includes('продолжить или начать заново'), 'быстрая игра: «Отмена» — практика на месте');
  await page.getByTestId('menu-shift').click();
  await page.getByTestId('restart-confirm').click();
  await page.getByTestId('shift-clock').waitFor({ timeout: 10_000 });
  check((await text(page, 'shift-clock')) === '08:00' && (await text(page, 'shift-counts')).startsWith('Принято: 0'), 'меню: «Начать заново» — день 1, 08:00');

  // песочница — после главы 2 кампании (spec 2026-10-rules, часть 72): пока глава не выполнена, в «Быстрой игре» она
  // закрыта и говорит, какая глава её откроет; достижение главы 2 в профиле — открыта
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').waitFor({ timeout: 10_000 });
  check(await page.getByTestId('menu-sandbox').isDisabled() && (await text(page, 'menu-sandbox')).includes('откроется после главы 2 «Приёмное»'),
    `песочница закрыта до главы 2: ${(await text(page, 'menu-sandbox')).replace(/\n/g, ' · ')}`);
  await page.evaluate(() => {
    const key = 'anamnez:saves/profile.json';
    const e = JSON.parse(localStorage.getItem(key) ?? 'null');
    e.data.achievements.got['ach.hospital'] = { at: new Date().toISOString(), by: 'e2e' };
    localStorage.setItem(key, JSON.stringify(e));
  });

  // песочница: пустой участок → регистратура (призрак тянут пальцем) → коридор кистью → отмена
  // и снова → карточка помещения → «Готово»; в меню «Продолжить» — песочница
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('sandbox-start').waitFor({ timeout: 10_000 });
  await page.getByTestId('sandbox-budget-generous').click();
  check((await text(page, 'sandbox-cash')) === 'Касса: 2\u00a0500\u00a0000\u00a0₽', `песочница: щедрый бюджет — ${await text(page, 'sandbox-cash')}`);
  await page.getByTestId('sandbox-budget-normal').click();
  await page.getByTestId('sandbox-start').click();
  await page.getByTestId('sandbox-build').waitFor({ timeout: 10_000 });
  check((await text(page, 'sandbox-open-needs')).includes('Регистратура, Зона ожидания, Кабинет врача'), `песочница: перед открытием — ${await text(page, 'sandbox-open-needs')}`);
  await page.getByTestId('sandbox-build').click();
  await page.getByTestId('build-map').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  const [plotW, plotH] = sandboxPlot;
  // где на экране клетка: масштаб — «весь участок на экране»; сдвиг — по подписи построенного
  // помещения (панель снизу меняет высоту карты, а камера стоит), пока его нет — участок по центру
  let anchor: { id: string; x: number; y: number } | undefined;
  const cellPoint = async (x: number, y: number) => {
    const box = (await page.getByTestId('build-map').boundingBox())!;
    const z = Math.min(box.width / (plotW * 16), box.height / (plotH * 16));
    const c = 16 * z;
    const label = anchor ? await page.getByTestId('build-map').getByTestId(`label-${anchor.id}`).boundingBox() : null;
    if (anchor && label) return { x: label.x + (x - anchor.x - 1 + 0.5) * c, y: label.y + (y - anchor.y - 1 + 0.5) * c };
    return { x: box.x + (box.width - plotW * c) / 2 + (x + 0.5) * c, y: box.y + (box.height - plotH * c) / 2 + (y + 0.5) * c };
  };
  const drag = async (cells: [number, number][]) => {
    const a = await cellPoint(...cells[0]);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    for (const c of cells.slice(1)) {
      const b = await cellPoint(...c);
      await page.mouse.move(b.x, b.y, { steps: 14 });
    }
    // палец задерживается на месте: последнее движение успевает дойти до жеста раньше, чем его отпустили
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(400);
  };
  const cash0 = await text(page, 'build-cash');
  await page.getByTestId('build-tool-room').click();
  // кабинет КТ (часть 40) — в списке помещений песочницы, с ценой
  const ctType = await text(page, 'room-type-room.ct');
  check(ctType.startsWith('Кабинет КТ') && ctType.includes('70 000 ₽'), `песочница: в списке помещений — «${ctType.replace(/\n/g, ' · ').slice(0, 120)}»`);
  // реанимация (spec 2026-10-chapter-4, часть 47) — тоже в списке, с ценой
  const ricuType = await text(page, 'room-type-room.ricu');
  check(ricuType.startsWith('Реанимация (ОРИТ)') && ricuType.includes('110 000 ₽'), `песочница: в списке помещений — «${ricuType.replace(/\n/g, ' · ').slice(0, 120)}»`);
  await page.getByTestId('room-type-room.reception').click();
  await page.getByTestId('build-place').waitFor({ timeout: 5000 });
  // призрак — посреди участка (17, 10); тянем на пять клеток влево
  await drag([[19, 13], [14, 13]]);
  await page.screenshot({ path: join(OUT, '12-build-ghost.png') });
  await page.getByTestId('build-place').click();
  await page.getByTestId('build-tool-corridor').waitFor({ timeout: 5000 });
  anchor = { id: 'r1', x: 12, y: 10 };
  const cash1 = await text(page, 'build-cash');
  check(cash1 !== cash0 && (await page.getByTestId('build-undo').innerText()).includes('(1)'), `стройка: регистратура построена — ${cash0} → ${cash1}`);
  await page.getByTestId('build-tool-corridor').click();
  const corridor: [number, number][] = [[4, 13], [4, 17], [34, 17]];
  await drag(corridor);
  const cash2 = await text(page, 'build-cash');
  check(cash2 !== cash1 && (await page.getByTestId('build-undo').innerText()).includes('(2)'), `стройка: коридор кистью — ${cash1} → ${cash2}`);
  await page.getByTestId('build-undo').click();
  check((await text(page, 'build-cash')) === cash1, 'стройка: «Отменить» — коридора нет, деньги вернулись полностью');
  await drag(corridor);
  await page.getByTestId('build-tool-done').click();
  await page.screenshot({ path: join(OUT, '12-build.png') });
  const reception = await cellPoint(14, 12);
  await page.mouse.click(reception.x, reception.y);
  await page.getByTestId('room-status').waitFor({ timeout: 5000 });
  check((await text(page, 'room-status')) === 'Не работает: нет регистратора', `стройка: карточка регистратуры — ${await text(page, 'room-status')}`);
  await page.getByTestId('room-card-close').click();
  await page.getByTestId('build-done').click();
  await page.getByTestId('sandbox-open-needs').waitFor({ timeout: 5000 });
  check((await text(page, 'sandbox-open-needs')).includes('Регистратура: нет регистратора, Зона ожидания, Кабинет врача'),
    `песочница: регистратура есть, регистратора нет — ${await text(page, 'sandbox-open-needs')}`);
  // персонал: кандидат-регистратор → нанять → назначить в регистратуру
  await page.getByTestId('sandbox-staff').click();
  // у каждого кандидата — портрет (0.5.7): в вебе два десятка холстов Skia рисует CanvasKit, на занятой машине — дольше 5 с
  await page.locator('[data-testid^="candidate-"]').first().waitFor({ timeout: 15_000 });
  const registrar = page.locator('[data-testid^="candidate-"]', { hasText: 'Регистратор' }).first();
  await registrar.click();
  await page.getByTestId('assign-r1').click();
  const hiredText = await page.locator('[data-testid^="staff-s"]').first().innerText();
  check(hiredText.includes('работает: регистратура'), `персонал: нанят и назначен — ${hiredText.replace(/\n/g, ' · ')}`);
  await page.goBack();
  await page.getByTestId('sandbox-open-needs').waitFor({ timeout: 5000 });
  check(!(await text(page, 'sandbox-open-needs')).includes('Регистратура') && await page.getByTestId('sandbox-open').isDisabled(), 'песочница: регистратор на месте, но без зоны ожидания и кабинета смену не открыть');
  // зона ожидания и кабинет врача вдоль коридора — смену можно открыть; принять пациента,
  // дожить до конца дня и закрыть его — в итогах касса (spec 2026-09-own-hospital, приёмка 5)
  await page.getByTestId('sandbox-build').click();
  await page.getByTestId('build-map').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  // где призрак — из подписи карты для чтения с экрана: «…: клетка 16, 10 — здесь нельзя»
  const ghostAt = async () => {
    const m = /клетка (\d+), (\d+)/.exec((await page.getByTestId('build-map').getAttribute('aria-label')) ?? '');
    return m ? [Number(m[1]), Number(m[2])] as [number, number] : undefined;
  };
  // тянем призрак за клетку внутри него, пока он не встанет куда нужно (жест в вебе может
  // отстать на клетку — тогда ещё раз с того места, где он оказался)
  const placeRoom = async (type: string, size: string, target: [number, number]) => {
    await page.getByTestId('build-tool-room').click();
    await page.getByTestId(`room-type-${type}`).click();
    const sized = page.getByTestId(`room-size-${size}`);
    if ((await sized.count()) > 0) await sized.click();
    await page.getByTestId('build-place').waitFor({ timeout: 5000 });
    for (let i = 0; i < 4; i++) {
      const at = await ghostAt();
      if (!at || (at[0] === target[0] && at[1] === target[1])) break;
      const grip: [number, number] = [at[0] + 2, at[1] + 2];
      await drag([grip, [grip[0] + target[0] - at[0], grip[1] + target[1] - at[1]]]);
    }
    check(JSON.stringify(await ghostAt()) === JSON.stringify(target), `стройка: ${type} — призрак в клетке ${target.join(', ')}`);
    await page.getByTestId('build-place').click();
    await page.getByTestId('build-tool-corridor').waitFor({ timeout: 5000 });
  };
  // над коридором, правее регистратуры: зона ожидания M и кабинет врача
  await placeRoom('room.waiting', 'M', [18, 10]);
  await placeRoom('room.office', 'M', [27, 10]);
  await page.getByTestId('build-done').click();
  await page.getByTestId('sandbox-open').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('sandbox-open').isDisabled()), 'песочница: регистратура, зона ожидания и кабинет у коридора, регистратор на месте — смену можно открыть');
  await page.getByTestId('sandbox-open').click();
  await skipToFirst(page);
  await page.getByTestId('shift-call').click();
  await page.getByTestId('exam-exam.ask_complaints').waitFor({ timeout: 10_000 });
  await page.getByTestId('exam-exam.ask_complaints').click();
  await page.getByTestId('visit-decide').click();
  await page.locator('[data-testid^="hint-"]').first().click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-home').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-payment').waitFor({ timeout: 10_000 });
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('tab-x4').click();
  const closable = page.locator('[data-testid="shift-close-day-early"], [data-testid="shift-close-day"]');
  check(await runClockUntil(page, async () => (await closable.count()) > 0, 180_000), 'песочница: смена дожита до конца дня');
  await closable.first().click();
  await page.getByTestId('summary-cash').waitFor({ timeout: 10_000 });
  // плитка «Принято» карточки дня (spec 2026-10-premium-polish): подпись и число — строками
  check(/^Принято\n1 из \d+$/.test(await text(page, 'summary-seen')), `песочница с пустого участка, итоги дня: ${(await text(page, 'summary-seen')).replace('\n', ' ')}`);
  check((await text(page, 'cash-now')).startsWith('В кассе: ') && (await page.getByTestId('cash-oms').count()) + (await page.getByTestId('cash-dms').count()) + (await page.getByTestId('cash-self').count()) === 1,
    `песочница с пустого участка, касса: ${await text(page, 'cash-now')}`);
  await page.goto(base);
  await page.getByTestId('menu-continue').waitFor({ timeout: 10_000 });
  check((await text(page, 'menu-continue')).includes('песочница: день 1'), `меню: «Продолжить» — последняя партия: ${(await text(page, 'menu-continue')).replace(/\n/g, ' · ')}`);

  // песочница заново — с готовой амбулаторией: штат на местах; продали иммунохимический
  // анализатор — ТТГ в карте пациента серым с причиной; «Открыть смену» — день 1 на своём плане
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-confirm').click();
  await page.getByTestId('sandbox-from-clinic').click();
  // Проверяем продажу одного прибора при исправном втором. У случайной клиники
  // в первый же день может сломаться гематологический анализатор (пример — зерно 236).
  // Только на время создания берём постоянный источник зерна. Поломки разыгрывает сама игра.
  const restoreSeedClock = await page.evaluateHandle(() => {
    const now = Date.now;
    Date.now = () => Date.UTC(2026, 11, 24, 9);
    return () => { Date.now = now; };
  });
  try {
    await page.getByTestId('sandbox-start').click();
    await page.getByTestId('sandbox-build').waitFor({ timeout: 10_000 });
  } finally {
    await restoreSeedClock.evaluate(restore => restore());
    await restoreSeedClock.dispose();
  }
  await page.getByTestId('sandbox-build').click();
  await page.getByTestId('build-map').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  anchor = undefined; // другая песочница: участок снова по центру
  const lab = await cellPoint(25, 3);
  await page.mouse.click(lab.x, lab.y);
  await page.getByTestId('room-sell-3').click();
  await page.getByTestId('room-card-close').click();
  await page.getByTestId('build-done').click();
  await page.getByTestId('sandbox-open').waitFor({ timeout: 5000 });
  await page.getByTestId('sandbox-open').click();
  await skipToFirst(page);
  check(await page.getByTestId('clinic-map').isVisible(), 'песочница: смена открыта — карта своей больницы');
  // касание помещения мимо людей — что это, работает ли, кто в нём (план тот же, что в практике)
  const ownMap = page.getByTestId('clinic-map');
  const ownCell = ((await ownMap.boundingBox())?.width ?? 0) / CLINIC.grid.w;
  const labRoom = CLINIC.rooms.find(r => r.type === 'lab')!;
  const tech = CLINIC.staff.find(x => x.role === 'labTech')!.cell;
  const far: [number, number] = [tech[0] - labRoom.x < labRoom.w / 2 ? labRoom.x + labRoom.w - 2 : labRoom.x + 1, tech[1] - labRoom.y < labRoom.h / 2 ? labRoom.y + labRoom.h - 2 : labRoom.y + 1];
  await ownMap.click({ position: { x: (far[0] + 0.5) * ownCell, y: (far[1] + 0.5) * ownCell } });
  await page.getByTestId('map-room').waitFor({ timeout: 5_000 });
  const labText = await text(page, 'map-room');
  check(labText.startsWith('Лаборатория') && labText.includes('Работает') && labText.includes('Лаборант: '), `песочница: касание помещения — «${labText.replace(/\n/g, ' · ')}»`);
  await page.screenshot({ path: join(OUT, '13-sandbox-room.png') });
  // где ждали сегодня (spec 2026-10-where-waited, часть 96): у регистратуры, оформившей кого-то по очереди, — «Сегодня: …»;
  // касание — в клетку подальше от регистратора и очереди, рядом с человеком касание выбрало бы его
  const desk = CLINIC.rooms.find(r => r.type === 'reception')!;
  const clerk = CLINIC.staff.find(x => x.role === 'registrar')!.cell;
  const inside: [number, number][] = [];
  for (let x = desk.x + 1; x < desk.x + desk.w - 1; x++) for (let y = desk.y + 1; y < desk.y + desk.h - 1; y++) inside.push([x, y]);
  inside.sort((u, v) => Math.hypot(v[0] - clerk[0], v[1] - clerk[1]) - Math.hypot(u[0] - clerk[0], u[1] - clerk[1]));
  const tapReception = async () => {
    let shown = '';
    for (const cell of inside.slice(0, 6)) {
      await ownMap.click({ position: { x: (cell[0] + 0.5) * ownCell, y: (cell[1] + 0.5) * ownCell } });
      await page.waitForTimeout(300);
      shown = (await page.getByTestId('map-room').count()) > 0 ? await text(page, 'map-room') : '';
      if (shown.startsWith('Регистратура')) break;
    }
    return shown;
  };
  let regText = await tapReception();
  // с тревожной жалобой регистратор ведёт сразу к медсестре, и в «Сегодня» регистратуры это не идёт; песочница засеяна
  // временем запуска, и первым в очереди бывает такой — тогда часы идут, пока регистратура не оформит кого-то по очереди
  // (так упал прогон 31.10.2026)
  if (!regText.includes('Сегодня: ')) {
    await fastClock(page);
    await runClockUntil(page, async () => (regText = await tapReception()).includes('Сегодня: '));
    await page.getByTestId('tab-pause').click();
    regText = await tapReception();
  }
  check(regText.startsWith('Регистратура') && /Сегодня: прошли \d+, ждали в среднем \d+\s*мин\s+Дольше всех — \d+\s*мин/.test(regText),
    `песочница: касание регистратуры — «${regText.replace(/\n/g, ' · ')}»`);
  await page.getByTestId('map-room').screenshot({ path: join(OUT, '13-room-today.png') });
  await page.getByTestId('shift-call').click();
  await page.getByTestId('exam-exam.ask_complaints').waitFor({ timeout: 10_000 });
  await showOrder(page, 'exam.tsh');
  const tsh = page.getByTestId('exam-exam.tsh');
  await tsh.waitFor({ timeout: 5000 });
  check(await tsh.isDisabled() && (await tsh.innerText()).includes('нет иммунохимического анализатора'), `песочница: ТТГ — «${(await tsh.innerText()).replace(/\n/g, ' · ')}»`);
  check(!(await page.getByTestId('exam-exam.cbc').isDisabled()), 'песочница: общий анализ крови — можно');
  await page.screenshot({ path: join(OUT, '13-sandbox-card.png') });
  await tab(page, 'card');
  check(/^(ОМС|ДМС|Платно): /.test(await visibleText(page, 'visit-payer')), `песочница: кто платит — ${await visibleText(page, 'visit-payer')}`);

  // поломка (FR-EQ-3, spec 2026-10-walk-breakdowns): с утра сломан рентген — у рентген-кабинета на карте знак «Аппарат в
  // ремонте», в журнале смены — строка о нём, в карте пациента снимок серым с причиной
  const broken = brokenSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', broken.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId(`sign-${broken.xray}`).waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  const repairSign = (await page.getByTestId(`sign-${broken.xray}`).getAttribute('aria-label')) ?? '';
  const brokenLog = await page.getByText('Не работает: цифровой рентгеновский аппарат (рентген-кабинет) — починят к завтра').count();
  check(repairSign === 'Аппарат в ремонте' && brokenLog > 0, `поломка: у рентген-кабинета — «${repairSign}», строка в журнале — ${brokenLog}`);
  await page.waitForTimeout(1500); // лист меню «Продолжить» ещё уезжает вниз (веб)
  await page.screenshot({ path: join(OUT, '13-sandbox-broken.png') });
  await page.getByTestId(`queue-${broken.id}`).click();
  await page.getByTestId('exam-exam.ask_complaints').waitFor({ timeout: 10_000 });
  await showOrder(page, 'exam.xray_chest');
  const brokenXray = page.getByTestId('exam-exam.xray_chest');
  await brokenXray.waitFor({ timeout: 5000 });
  check(await brokenXray.isDisabled() && (await brokenXray.innerText()).includes('цифровой рентгеновский аппарат в ремонте — починят к завтра'),
    `поломка: снимок — «${(await brokenXray.innerText()).replace(/\n/g, ' · ')}»`);

  // конец дня в песочнице из сохранения: итоги — касса по плательщикам и статьям, репутация;
  // у приёма — оплата после экспертизы
  // сначала — в меню: живой партии в памяти нет, её сохранение уже на диске; потом подменить его
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', sandboxEndOfDaySave()]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-close-day').waitFor({ timeout: 15_000 });
  await page.getByTestId('shift-close-day').click();
  await page.getByTestId('summary-cash').waitFor({ timeout: 10_000 });
  check((await text(page, 'cash-now')).startsWith('В кассе: '), `песочница, итоги дня: ${await text(page, 'cash-now')}`);
  check(/^Итог дня: [+−]?\d/.test(await text(page, 'cash-net')), `песочница, итоги дня: ${await text(page, 'cash-net')}`);
  check(/^Репутация: \d+ → \d+$/.test(await text(page, 'rep-line')), `песочница, итоги дня: ${await text(page, 'rep-line')}`);
  await page.waitForTimeout(1500); // лист меню «Продолжить» ещё уезжает вниз (веб)
  await page.screenshot({ path: join(OUT, '14-sandbox-summary.png'), fullPage: true });
  await page.locator('[data-testid^="case-"]').first().click();
  await page.getByTestId('visit-payment').waitFor({ timeout: 10_000 });
  check(/^оплата\n(омс|дмс|платно): \d/i.test(await text(page, 'visit-payment')), `песочница, итог приёма: ${(await text(page, 'visit-payment')).replace(/\n/g, ' · ')}`);

  // нанятый врач, часть 19: посреди дня его пациент — в разделе «У врачей»; открыть — карта
  // только для чтения, «Забрать себе» — пациент у вас в кабинете со всем, что врач узнал
  const mid = hiredMidDaySave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', mid.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-colleagues').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  const atDoctor = await text(page, `colleague-${mid.id}`);
  // подпись раздела — заглавными (стиль подписей), innerText отдаёт как на экране
  check(/^у врачей\n/i.test(await text(page, 'shift-colleagues')) && /\nтерапевт .+ · на приёме с \d\d:\d\d$/.test(atDoctor),
    `нанятый врач, «У врачей»: ${atDoctor.replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(1500); // лист меню «Продолжить» ещё уезжает вниз (веб)
  await page.screenshot({ path: join(OUT, '14-hired-colleagues.png'), fullPage: true });
  await page.getByTestId(`colleague-${mid.id}`).click();
  await page.getByTestId('visit-colleague').waitFor({ timeout: 10_000 });
  const took = await text(page, 'colleague-take');
  check((await text(page, 'visit-colleague')).startsWith('Приём ведёт терапевт') && took.includes('Забрать себе') && took.includes('Сразу к вам в кабинет')
    && (await page.getByTestId('visit-decide').count()) === 0 && (await page.getByTestId('exam-exam.ask_onset').count()) === 0,
    `приём врача — только для чтения: ${await text(page, 'visit-colleague')} · ${took.replace(/\n/g, ' · ')}`);
  await page.screenshot({ path: join(OUT, '14-hired-colleague-case.png'), fullPage: true });
  await page.getByTestId('colleague-take').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  await tab(page, 'ask');
  check((await page.locator('[data-testid="visit-colleague"]:visible').count()) === 0 && (await visible(page, 'exam-exam.ask_onset').count()) + (await visible(page, 'done-exam.ask_onset').count()) === 1,
    'забрали себе: пациент у вас в кабинете, карта — ваша');

  // нанятый врач (spec 2026-09-hired-doctors): песочница с терапевтом во втором кабинете — в
  // итогах дня его строка и его приёмы к разбору, а в «Персонале» он — во втором кабинете врача
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', hiredEndOfDaySave()]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-close-day').waitFor({ timeout: 15_000 });
  await page.getByTestId('shift-close-day').click();
  await page.getByTestId('summary-colleagues').waitFor({ timeout: 10_000 });
  const colleagues = await text(page, 'summary-colleagues');
  // с нанятым врачом: в плитке — все вместе, строкой под плитками — кто сколько (spec 2026-10-premium-polish)
  check(/^Принято\n\d+ из \d+$/.test(await text(page, 'summary-seen')) && /^Вами — \d+, врачами — [1-9]\d*$/.test(await text(page, 'summary-seen-by'))
    && /терапевт\nПринято: [1-9]/.test(colleagues),
    `нанятый врач, итоги дня: ${(await text(page, 'summary-seen')).replace('\n', ' ')} · ${await text(page, 'summary-seen-by')} · ${colleagues.replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(1500); // лист меню «Продолжить» ещё уезжает вниз (веб)
  await page.screenshot({ path: join(OUT, '14-hired-summary.png'), fullPage: true });
  // разбор приёма врача — как ваш: кто вёл, его лечение, как прошёл бы разумный
  await page.getByTestId('summary-colleagues').locator('[data-testid^="case-"]').first().click();
  await page.getByTestId('visit-by-doctor').waitFor({ timeout: 10_000 });
  check(/^Приём (вёл|вела) терапевт /.test(await text(page, 'visit-by-doctor')) && (await page.getByTestId('visit-truth').count()) === 1,
    `разбор приёма врача: ${await text(page, 'visit-by-doctor')}`);
  await page.screenshot({ path: join(OUT, '14-hired-review.png'), fullPage: true });
  await page.getByTestId('shift-to-summary').click();
  await page.getByTestId('summary-colleagues').waitFor({ timeout: 10_000 });
  await page.getByTestId('sandbox-staff').click();
  await page.getByTestId('staff-total').waitFor({ timeout: 10_000 });
  const staffTexts = await page.locator('[data-testid^="staff-s"]').allInnerTexts();
  check(staffTexts.some(x => x.includes('Терапевт') && x.includes('работает: кабинет врача №\u00a02')), `нанятый врач в «Персонале»: ${staffTexts.find(x => x.includes('Терапевт'))?.replace(/\n/g, ' · ')}`);
  // портреты персонала (0.5.7): у каждого нанятого и кандидата — свой рисунок
  const people = page.locator('[data-testid^="staff-s"]:not([data-testid="staff-sheet"]), [data-testid^="candidate-"]');
  const faces = await people.locator('canvas').count();
  check(faces > 0 && faces === await people.count(), `«Персонал»: портреты у ${faces} из ${await people.count()}`);
  await page.screenshot({ path: join(OUT, '14-staff.png'), fullPage: true });

  // стационар (spec 2026-09-chapter-2, часть 26): утро дня 2 — вчерашний пациент в палате,
  // «Обход · 1»; на обходе — сутки, как идёт болезнь, температура по суткам; в решении
  // следующего — «В палату» со свободными койками; положили — лежат двое; выписали первого —
  // в итогах дня стационар, в кассе — случай стационара и койко-дни
  const w = wardSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', w.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('rounds-open').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  check((await text(page, 'rounds-open')).startsWith('Обход · 1'), `стационар: на экране смены — ${(await text(page, 'rounds-open')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('rounds-open').click();
  await page.getByTestId(`round-${w.admitted}`).waitFor({ timeout: 10_000 });
  const round = await text(page, `round-${w.admitted}`);
  check(round.includes('В стационаре 1\u00a0сутки · обычно до ') && /\nТемпература: \d+,\d → \d+,\d\u00a0°C\n/.test(round) && round.includes('Лечение: '),
    `стационар, обход: ${round.replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '16-ward-rounds.png'), fullPage: true });
  await page.goBack();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  await visible(page, 'visit-decide').click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-admit').waitFor({ timeout: 5000 });
  const admit = await text(page, 'setting-admit');
  check(admit.startsWith('В палату') && admit.includes('свободно 3 из 4') && (await text(page, 'setting-ward')).startsWith('Направить в другую больницу'),
    `стационар, решение: ${admit.replace(/\n/g, ' · ')} · ${(await text(page, 'setting-ward')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('setting-admit').click();
  await page.screenshot({ path: join(OUT, '16-ward-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  check((await text(page, 'visit-outcome')).includes('Лежит в палате'), `стационар, итог приёма: ${await text(page, 'visit-outcome')}`);
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('rounds-open').waitFor({ timeout: 10_000 });
  check((await text(page, 'rounds-open')).startsWith('Обход · 2'), `стационар: положили второго — ${(await text(page, 'rounds-open')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('rounds-open').click();
  await page.getByTestId(`round-discharge-${w.admitted}`).click();
  await page.getByTestId(`round-${w.admitted}`).waitFor({ state: 'detached', timeout: 5000 });
  check((await page.locator('[data-testid^="round-state-"]').count()) === 1, 'стационар: выписан — на обходе остался один');
  await page.goBack();
  await page.locator('[data-testid="shift-close-day-early"], [data-testid="shift-close-day"]').first().click();
  await page.getByTestId('summary-ward').waitFor({ timeout: 10_000 });
  const wardDay = await text(page, 'summary-ward');
  check(wardDay.includes('Поступили: 1, выписаны: 1, переведены: 0. Лежат: 1.') && (await page.getByTestId('cash-ward').count()) === 1,
    `стационар, итоги дня: ${wardDay.replace(/\n/g, ' · ')} · ${(await text(page, 'summary-cash')).replace(/\n/g, ' · ')}`);
  check((await text(page, 'summary-cash')).includes('Стационар: койко-дни'), 'стационар, касса: койко-дни — отдельной статьёй');
  // первая — лёгкая кишечная инфекция: лечится дома, за госпитализацию без показаний страховая не платит
  check((await text(page, 'cash-ward-note')) === 'Госпитализация без показаний — 1: не оплачено', `стационар, касса: ${await text(page, 'cash-ward-note')}`);
  await page.waitForTimeout(1500); // лист меню «Продолжить» ещё уезжает вниз (веб)
  await page.screenshot({ path: join(OUT, '16-ward-summary.png'), fullPage: true });

  // скорая (spec 2026-09-chapter-2, часть 27): после рабочих часов привезённые ждут сортировки —
  // карточка «Скорая», внизу — «сортировать»; лист передачи — повод, что измерил фельдшер, на «Студенте» — NEWS2;
  // отсортировали — в очереди со значком «скорая»; позвали — карта сразу (смотрят в смотровой);
  // в итогах дня — сверка со шкалой и «не отсортировали»
  const amb = ambulanceSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', amb.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId(`ambulance-${amb.id}`).waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  const row = await text(page, `ambulance-${amb.id}`);
  check(/\nповод: .+ · в смотровой приёмного$/.test(row), `скорая: ждут сортировки — ${row.replace(/\n/g, ' · ')}`);
  // внизу — не «Пропустить ожидание»: сначала сортировать первого привезённого
  const sortNext = await text(page, 'shift-sort');
  check(sortNext.startsWith(`Скорая: ${row.split('\n')[0]} — сортировать`) && (await page.getByTestId('shift-skip').count()) === 0, `скорая, кнопка внизу: ${sortNext}`);
  await page.getByTestId('shift-sort').click();
  await page.getByTestId('handover-news2').waitFor({ timeout: 5000 });
  const handover = await text(page, 'handover-sheet');
  // подписи листа — прописными (стиль подписей), innerText отдаёт как на экране
  check(/^NEWS2 — \d+\u00a0балл/.test(await text(page, 'handover-news2')) && handover.toLowerCase().includes('фельдшер измерил') && /Пульс \d+\sуд\/мин/.test(handover),
    `скорая, лист передачи: ${handover.replace(/\n/g, ' · ').slice(0, 220)}`);
  // на «Студенте» — и тревожный признак, если цвет поднял он, а не баллы
  const flagLine = (await page.getByTestId('handover-flag').count()) > 0 ? await text(page, 'handover-flag') : undefined;
  check(amb.flag === undefined ? flagLine === undefined : flagLine?.startsWith(`Тревожный признак: ${amb.flag.toLowerCase()} — `) === true,
    `скорая, тревожный признак в листе: ${flagLine ?? 'нет — цвет дали баллы'}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '17-ambulance-handover.png') });
  await page.getByTestId(`sort-${amb.scale}`).click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  const queued = await text(page, `queue-${amb.id}`);
  // скорая не платит отдельно: привезённый — всегда ОМС
  check(queued.includes('скорая') && queued.includes('ОМС') && (await page.getByTestId(`ambulance-${amb.id}`).count()) === 0,
    `скорая: отсортирован — в очереди: ${queued.replace(/\n/g, ' · ')}`);
  await page.getByTestId(`queue-${amb.id}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  check(true, 'скорая: позвали — карта сразу, без похода в кабинет');
  await visible(page, 'visit-decide').click();
  await page.getByTestId(`dx-${amb.dx}`).click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  await page.getByTestId('shift-to-queue').click();
  await page.locator('[data-testid="shift-close-day-early"], [data-testid="shift-close-day"]').first().click();
  await page.getByTestId('summary-ambulance').waitFor({ timeout: 10_000 });
  const ambDay = await text(page, 'summary-ambulance');
  check(ambDay.includes(`Привезли: ${amb.cars}, отсортировали: 1.`) && ambDay.includes('Со шкалой совпало: 1. Недооценили: 0, переоценили: 0.')
    && (amb.cars === 1 || ambDay.includes(`Не отсортировали до конца дня: ${amb.cars - 1}.`)), `скорая, итоги дня: ${ambDay.replace(/\n/g, ' · ')}`);
  // где ждали (spec 2026-10-where-waited, часть 96): места по убыванию среднего ожидания; где меньше 5 минут — одной строкой
  await page.getByTestId('summary-waits').waitFor({ timeout: 10_000 });
  const waitsDay = await text(page, 'summary-waits');
  // заголовок карточки — капителью (textTransform), в тексте страницы он прописными
  check(/^где ждали/i.test(waitsDay) && /(: (прошли|проб) \d+, ждали в среднем \d+\s*мин|Без очереди: )/.test(waitsDay), `где ждали, итоги дня: ${waitsDay.replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(1500); // лист меню «Продолжить» ещё уезжает вниз (веб)
  await page.screenshot({ path: join(OUT, '17-ambulance-summary.png'), fullPage: true });
  await page.getByTestId('summary-waits').screenshot({ path: join(OUT, '17-where-waited.png') });

  // первые меры у скорой (spec 2026-10-first-measures, часть 95): привезли с низкой сатурацией — в листе передачи монитор
  // и «Первые меры», на «Студенте» — что сделать сразу; «Кислород» делает медсестра, после сортировки он «В смотровой»; в
  // карте — «дано в …», в листе назначений кислород отмечен, с временем, снять нельзя
  const ox = measuresSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', ox.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId(`ambulance-${ox.id}`).waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`ambulance-${ox.id}`).click();
  await page.getByTestId('handover-measures').waitFor({ timeout: 5000 });
  const firstSheet = await text(page, 'handover-measures');
  check(firstSheet.includes(`сатурация ${ox.spo2}\u00a0%`) && firstSheet.includes(`кислород — сатурация ${ox.spo2}\u00a0%`) && (await text(page, 'measure-tx.oxygen_mask')).includes('дать'),
    `первые меры, лист передачи: ${firstSheet.replace(/\n/g, ' · ').slice(0, 260)}`);
  await page.getByTestId('measure-tx.oxygen_mask').click();
  const doing = await text(page, 'measure-tx.oxygen_mask');
  check(doing.includes('медсестра: 2\u00a0мин') && (await page.getByTestId('measure-tx.oxygen_mask').getAttribute('aria-checked')) === 'true',
    `первые меры: кислород — ${doing.replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '17-first-measures.png') });
  await page.getByTestId(`sort-${ox.scale}`).click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  const bay = await text(page, `bay-${ox.id}`);
  check(bay.includes('монитор и первые меры'), `первые меры: «В смотровой» — ${bay.replace(/\n/g, ' · ')}`);
  await page.getByTestId(`queue-${ox.id}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  // расспрос — минуты: медсестра за них успевает
  await tab(page, 'ask');
  await page.getByTestId('exam-exam.ask_complaints').click();
  await page.getByTestId('done-exam.ask_complaints').waitFor({ timeout: 5000 });
  await page.getByTestId('exam-exam.ask_onset').click();
  await page.getByTestId('done-exam.ask_onset').waitFor({ timeout: 5000 });
  // в карте, на «Карте», — коротко: строка монитора и «Первые меры»; кнопки мер — в листе по касанию
  await part(page, 'results');
  const head = await visibleText(page, 'visit-measures');
  check(/^МОНИТОР|^МЕДСЕСТРА СМОТРОВОЙ/.test(head) && /Кислород: дано в \d\d:\d\d/.test(head) && (await visible(page, 'measure-tx.oxygen_mask').count()) === 0,
    `первые меры, карта: ${head.replace(/\n/g, ' · ').slice(0, 200)}`);
  await visible(page, 'visit-measures-open').first().click();
  await page.getByTestId('visit-measures-sheet').waitFor({ timeout: 5000 });
  check((await page.getByTestId('measure-tx.oxygen_mask').getAttribute('aria-checked')) === 'true' && (await page.getByTestId('measure-tx.iv_fluids').isEnabled()),
    'первые меры, карта: лист мер — кислород дан, инфузию можно дать');
  await page.getByTestId('visit-measures-sheet-close').click();
  await page.getByTestId('visit-measures-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await visible(page, 'visit-decide').click();
  await page.getByTestId(`dx-${ox.dx}`).click();
  await page.getByTestId('decision-to-plan').click();
  const given = visible(page, 'tx-tx.oxygen_mask').first();
  check((await given.getAttribute('aria-checked')) === 'true' && (await given.isDisabled()) && /первая мера — дано в \d\d:\d\d/.test(await given.innerText()),
    `первые меры, лист назначений: ${(await given.innerText()).replace(/\n/g, ' · ')}`);
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  await page.getByTestId('shift-to-queue').click();

  // сроки и ЭКГ у постели (spec 2026-10-chapter-3, часть 37): привезли давящую боль в груди —
  // в карте строка срока, ЭКГ у постели за 5 минут, результат сразу; в разборе — «Сроки», в
  // итогах дня — «в срок: 1 из 1»
  const bed = bedsideSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', bed.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId(`ambulance-${bed.id}`).waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`ambulance-${bed.id}`).click();
  await page.getByTestId(`sort-${bed.scale}`).click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByTestId(`queue-${bed.id}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const targetLine = await text(page, 'visit-target-0');
  check(/^ЭКГ при боли в груди — в первые 10\u00a0минут; с прихода — \d+\u00a0мин$/.test(targetLine), `сроки: в карте — «${targetLine}»`);
  await showOrder(page, 'exam.ecg');
  const ecgButton = await text(page, 'exam-exam.ecg');
  check(ecgButton.includes('у постели, 5\u00a0мин · 400\u00a0₽'), `ЭКГ у постели: ${ecgButton.replace(/\n/g, ' · ')}`);
  await order(page, 'exam.ecg');
  await page.getByTestId('done-exam.ecg').waitFor({ timeout: 10_000 });
  // у постели — сразу, без «будет в …»
  const ecgDone = await text(page, 'done-exam.ecg');
  check(!ecgDone.includes('Будет в') && (await page.getByTestId('visit-wait').count()) === 0, `ЭКГ у постели: сразу — «${ecgDone.replace(/\n/g, ' · ').slice(0, 120)}»`);
  // сделанный срок — на «Карте», в шапке — только идущие (0.6.0)
  check((await visible(page, 'visit-target-0').count()) === 0, 'сроки: сделанный срок ушёл из шапки');
  await tab(page, 'card');
  const doneLine = await text(page, 'visit-target-0');
  check(/^ЭКГ при боли в груди — через \d+\u00a0мин после прихода, в срок$/.test(doneLine), `сроки: сделано — «${doneLine}»`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '17-bedside-ecg.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await page.getByTestId(`dx-${bed.dx}`).click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  const targetsGrade = await text(page, 'visit-targets-grade');
  const reviewLine = await text(page, 'visit-target-line-0');
  check(targetsGrade === 'A' && /^• ЭКГ при боли в груди: через \d+\u00a0мин после прихода — в срок$/.test(reviewLine), `сроки, разбор: ${targetsGrade} · ${reviewLine}`);
  await page.getByTestId('shift-to-queue').click();
  // рабочие часы ещё идут — «Закрыть день» появится после них
  await page.getByTestId('tab-x4').click();
  const closeBed = page.locator('[data-testid="shift-close-day-early"], [data-testid="shift-close-day"]');
  check(await runClockUntil(page, async () => (await closeBed.count()) > 0, 120_000), 'сроки: день дожит до конца рабочих часов');
  await closeBed.first().click();
  await page.getByTestId('summary-targets').waitFor({ timeout: 10_000 });
  const targetsDay = await text(page, 'summary-targets');
  check(targetsDay.includes('ЭКГ при боли в груди в срок: 1 из 1.'), `сроки, итоги дня: ${targetsDay.replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(1500); // лист меню «Продолжить» ещё уезжает вниз (веб)
  await page.screenshot({ path: join(OUT, '17-targets-summary.png'), fullPage: true });

  // исход перевода по часам (spec 2026-10-chapter-3, часть 39б): в смотровой — инфаркт с подъёмом ST
  // в первые часы, без противопоказаний; ЭКГ у постели, тромболизис со спутниками и «Вызвать скорую» —
  // в итоге приёма строка о сосудистом центре, в разборе — сроки тромболизиса и перевода
  const lysisRisks = ['risk.anticoagulants', 'risk.bleeding_tendency', 'risk.recent_bleed_surgery', 'risk.stroke_history'];
  const mi = bedsideSave(db => {
    for (let seed = 9100; ; seed++) {
      const x = generatePatient(db, seed, { department: 'dept.therapy', season: 'winter', primary: 'cond.acs', params: { type: 'stemi', killip: 'i' } });
      if (x.truth.values['hx.onset_hours'] <= 3 && x.complaints.includes('sym.chest_pain_pressing') && !lysisRisks.some(r => x.truth.risks.includes(r))) return x;
    }
  });
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', mi.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId(`ambulance-${mi.id}`).waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`ambulance-${mi.id}`).click();
  await page.getByTestId(`sort-${mi.scale}`).click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByTestId(`queue-${mi.id}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  await order(page, 'exam.ecg');
  await page.getByTestId('done-exam.ecg').waitFor({ timeout: 10_000 });
  // ЭКГ находит подъём ST не у каждого (чувствительность 92 %): сроки смотровой — когда нашла
  const st = (await text(page, 'done-exam.ecg')).includes('Подъём сегмента ST в отведениях');
  await visible(page, 'visit-decide').click();
  await page.getByTestId('dx-cond.acs').click();
  await page.getByTestId('decision-to-plan').click();
  for (const tx of ['tx.thrombolysis', 'tx.aspirin_acs', 'tx.clopidogrel', 'tx.enoxaparin_acs']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-ambulance').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  const rsc = await text(page, 'visit-outcome');
  check(/(Переведён|Переведена) в сосудистый центр\. Тромболизис (помог|не помог)|в сосудистом центре на \d-е\u00a0сутки/.test(rsc), `исход перевода: «${rsc.replace(/\n/g, ' · ').slice(0, 220)}»`);
  const lines: string[] = [];
  for (let i = 0; (await page.getByTestId(`visit-target-line-${i}`).count()) > 0; i++) lines.push(await text(page, `visit-target-line-${i}`));
  const lysisLine = lines.some(l => /^• Тромболизис при подъёме ST: через \d+\u00a0мин после ЭКГ с подъёмом ST — /.test(l));
  const transferLine = lines.some(l => /^• Перевод при подъёме ST: через \d+\u00a0мин после прихода — в срок$/.test(l));
  check(st ? lysisLine && transferLine : !lysisLine && !transferLine, `сроки тромболизиса и перевода (ЭКГ ${st ? 'нашла' : 'не нашла'} подъём ST): ${lines.join(' · ')}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '17-rsc-outcome.png'), fullPage: true });
  await page.getByTestId('shift-to-queue').click();

  // ОКС без подъёма ST (spec 2026-10-chapter-3, часть 39в): тропонин по алгоритму 0/1 час — одно
  // назначение, два результата; пока второго нет — «будет в …»; прирост подтверждает инфаркт, правило
  // («Студент») — коронарография в первые сутки, перевод; в разборе — без «не назначено»
  const nste = bedsideSave(db => {
    for (let seed = 9300; ; seed++) {
      const x = generatePatient(db, seed, { department: 'dept.therapy', season: 'winter', primary: 'cond.acs', params: { type: 'nste', mi: 'yes', killip: 'i' } });
      // возраст — как у ОКС в базе (с 35 лет): иначе вывод «Студента» его не предложит; сатурация не
      // ниже 90 — без обязательного кислорода
      if (x.age >= 45 && x.complaints.includes('sym.chest_pain_pressing') && x.truth.risks.length === 0 && x.truth.conditions[0].params.spo2_below90 === 'no') return x;
    }
  });
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', nste.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId(`ambulance-${nste.id}`).waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`ambulance-${nste.id}`).click();
  await page.getByTestId(`sort-${nste.scale}`).click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByTestId(`queue-${nste.id}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  await order(page, 'exam.troponin_hs');
  await page.getByTestId('done-exam.troponin_hs').waitFor({ timeout: 10_000 });
  const tropWait = await text(page, 'done-exam.troponin_hs');
  check(tropWait.includes('Будет в'), `тропонин: ждём — «${tropWait.replace(/\n/g, ' · ').slice(0, 120)}»`);
  // ждать — до первого результата, потом до второго (привезённая скорая обрывает ожидание — ещё раз)
  for (let i = 0; i < 8 && (await page.getByTestId('visit-wait').count()) > 0; i++) await page.getByTestId('visit-wait').click();
  const tropDone = await text(page, 'done-exam.troponin_hs');
  check(/Через час тропонин T вырос на \d+\sнг\/л — 5 и больше/.test(tropDone) && /Тропонин T \d+\sнг\/л — (52 и выше|ниже 12)/.test(tropDone),
    `тропонин 0/1 час: «${tropDone.replace(/\n/g, ' · ').slice(0, 220)}»`);
  await part(page, 'board');
  const ruleLine = await text(page, 'rule-rule.acs_invasive');
  check(ruleLine.startsWith('Коронарография в первые сутки при ОКС. Коронарография в первые сутки — перевод в сосудистый центр'), `правило коронарографии: «${ruleLine.slice(0, 160)}»`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '18-troponin.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await page.getByTestId('dx-cond.acs').click();
  await page.getByTestId('decision-to-plan').click();
  for (const tx of ['tx.aspirin_acs', 'tx.nitroglycerin', 'tx.enoxaparin_acs']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-ambulance').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  // замечаний разбора о лечении нет: клопидогрел перед коронарографией не дали, антикоагулянт — облегчает
  const nsteReview = await page.locator('body').innerText();
  check(!/не назначено|здесь не показано/i.test(nsteReview), `ОКС без подъёма ST, перевод: разбор — «${nsteReview.replace(/\n/g, ' · ').slice(0, 260)}»`);
  await page.getByTestId('shift-to-queue').click();

  // стенокардия напряжения (spec 2026-10-chapter-3, часть 39г): боль при нагрузке — жалоба, расспрос о боли в
  // груди её не повторяет, а отвечает: давно, не чаще, в покое не давит; дома — нитроглицерин,
  // бета-адреноблокатор и статин, в разборе нет «не назначено»
  const angina = anginaSave();
  const ac = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await ac.addInitScript(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/shift.json', angina.save]);
  const pa = await ac.newPage();
  pa.on('pageerror', e => errors.push(String(e)));
  await pa.goto(`${base}/shift`);
  await pa.getByTestId(`queue-${angina.id}`).waitFor({ timeout: 15_000 });
  await pa.getByTestId('tab-pause').click();
  await pa.getByTestId(`queue-${angina.id}`).click();
  await visible(pa, 'visit-decide').waitFor({ timeout: 15_000 });
  await tab(pa, 'ask');
  await pa.getByTestId('exam-exam.ask_chest_pain').click();
  await pa.getByTestId('done-exam.ask_chest_pain').waitFor({ timeout: 5000 });
  const anginaAsk = await text(pa, 'done-exam.ask_chest_pain');
  check(anginaAsk.includes('Приступы такие же') && anginaAsk.includes('Давящей боли за грудиной в покое нет'), `стенокардия напряжения: расспрос — «${anginaAsk.replace(/\n/g, ' · ').slice(0, 240)}»`);
  await pa.screenshot({ path: join(OUT, '19-angina-reply.png') });
  await visible(pa, 'visit-decide').click();
  await pa.getByTestId('dx-cond.angina_stable').click();
  await pa.getByTestId('decision-to-plan').click();
  for (const tx of ['tx.nitroglycerin', 'tx.beta_blocker', 'tx.statin']) await pa.getByTestId(`tx-${tx}`).click();
  await pa.getByTestId('setting-home').click();
  await pa.getByTestId('visit-finish').click();
  await pa.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const anginaReview = await pa.locator('body').innerText();
  check(anginaReview.includes('Стабильная стенокардия напряжения') && !/не назначено|здесь не показано/i.test(anginaReview),
    `стенокардия напряжения: дома, разбор — «${anginaReview.replace(/\n/g, ' · ').slice(0, 260)}»`);
  await pa.waitForTimeout(500);
  await pa.screenshot({ path: join(OUT, '19-angina.png'), fullPage: true });
  await ac.close();
  // туберкулёз лёгких (часть 110, spec 2026-11-tb): в карте — кашель дольше трёх недель, тени в верхних отделах с полостью
  // и КУМ в мокроте; у «Студента» в снимке крупно тени и полость обведены; «К фтизиатру» — разбор без замечаний о месте,
  // исход — направлен в противотуберкулёзный диспансер; в энциклопедии — где лечить и путь передачи
  const tb = tbSave();
  const tbc = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await tbc.addInitScript(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/shift.json', tb.save]);
  const ptb = await tbc.newPage();
  ptb.on('pageerror', e => errors.push(String(e)));
  await ptb.goto(`${base}/shift`);
  // больной уже на приёме: смена открывается его картой или паузой перед ней
  const tbFirst = await Promise.race([
    visible(ptb, 'visit-decide').waitFor({ timeout: 15_000 }).then(() => 'visit'),
    ptb.getByTestId('shift-continue').waitFor({ timeout: 15_000 }).then(() => 'continue'),
  ]);
  if (tbFirst === 'continue') await ptb.getByTestId('shift-continue').click();
  await visible(ptb, 'visit-decide').waitFor({ timeout: 15_000 });
  const tbCard = (await ptb.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(tbCard.includes('Кашель четвёртую неделю не проходит') || tbCard.includes('Кашляю уже почти месяц'), `туберкулёз: в карте — кашель дольше трёх недель`);
  check(tbCard.includes('В верхних отделах справа — неоднородная инфильтрация и очаговые тени') && tbCard.includes('В инфильтрате справа — полость распада')
    && tbCard.includes('найдены кислотоустойчивые микобактерии'), `туберкулёз: в карте — тени, полость и КУМ («${tbCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(ptb, 'result-xray').scrollIntoViewIfNeeded();
  await ptb.screenshot({ path: join(OUT, '19-tb-card.png'), fullPage: true });
  await visible(ptb, 'result-open').click();
  await ptb.getByTestId('viewer').waitFor({ timeout: 5000 });
  await ptb.waitForTimeout(500);
  check(await ptb.getByTestId('viewer-mark-img.cxr_tb').isVisible() && await ptb.getByTestId('viewer-mark-img.cxr_cavity').isVisible(),
    'туберкулёз, «Студент»: в снимке крупно — «Очаги и инфильтрация» и «Полость распада» обведены');
  await ptb.screenshot({ path: join(OUT, '19-tb-xray.png') });
  await ptb.getByTestId('viewer-close').click();
  await ptb.getByTestId('viewer').waitFor({ state: 'detached', timeout: 5000 });
  await visible(ptb, 'visit-decide').click();
  await ptb.getByTestId('dx-cond.pulmonary_tb').click();
  await ptb.getByTestId('decision-to-plan').click();
  check((await ptb.getByTestId('setting-phthisiatry').innerText()).includes('К фтизиатру'), 'туберкулёз: на экране решения — «К фтизиатру»');
  await ptb.getByTestId('setting-phthisiatry').click();
  await ptb.screenshot({ path: join(OUT, '19-tb-decision.png'), fullPage: true });
  await ptb.getByTestId('visit-finish').click();
  await ptb.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const tbReview = (await ptb.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(tbReview.includes('Туберкулёз лёгких') && /Направлена? в противотуберкулёзный диспансер/.test(tbReview),
    `туберкулёз: исход — направлен в противотуберкулёзный диспансер («${tbReview.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  // «ничего не назначено» — сам лист: лечит фтизиатр; замечание «не назначено» — о пропущенном обязательном
  await checkGrade(ptb, 'setting', 'Место лечения', ['A'], 'туберкулёз, «К фтизиатру»');
  check(!/Нужно было|Хватило бы|вредно/.test(tbReview) && !/(?<!ничего )не назначено/.test(tbReview), 'туберкулёз: «К фтизиатру» — без замечаний о месте и лечении');
  await ptb.screenshot({ path: join(OUT, '19-tb-review.png'), fullPage: true });
  await ptb.goto(`${base}/encyclopedia/article/cond.pulmonary_tb`);
  await visible(ptb, 'enc-article-title').waitFor({ timeout: 10_000 });
  const tbArticle = (await ptb.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(ptb, 'enc-article-title')) === 'Туберкулёз лёгких' && tbArticle.includes('Обычно — к фтизиатру, в противотуберкулёзный диспансер.')
    && tbArticle.includes('Заразна: передаётся по воздуху.'), `энциклопедия, туберкулёз: где лечить и путь передачи`);
  await tbc.close();
  // «Практикант» (spec 2026-10-trainee): в карте сверху — то, что относится к жалобе, остальное — «Остальное — N»
  const trainee = traineeSave();
  const tc = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await tc.addInitScript(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/shift.json', trainee.save]);
  const pt = await tc.newPage();
  pt.on('pageerror', e => errors.push(String(e)));
  await pt.goto(`${base}/shift`);
  await pt.getByTestId(`queue-${trainee.id}`).waitFor({ timeout: 15_000 });
  await pt.getByTestId('tab-pause').click();
  await pt.getByTestId(`queue-${trainee.id}`).click();
  await visible(pt, 'visit-decide').waitFor({ timeout: 15_000 });
  // подсказка «Практиканту» (часть 94): при боли в пояснице опасного — реже 1 из 100
  check((await text(pt, 'danger-strip')).startsWith('Опасных причин при этих жалобах почти не бывает'), `«Практикант»: опасных причин нет — ${await text(pt, 'danger-strip')}`);
  // полоса опасных причин закрывается (часть 105)
  await pt.getByTestId('danger-close').click();
  check((await pt.getByTestId('danger-strip').count()) === 0 && (await pt.getByTestId('likely-strip').count()) === 1, '«Практикант»: полоса опасных причин закрыта, «Похоже на» — на месте');
  await pt.getByTestId('tab-order').click();
  // строки бланка с галочкой, без их «?» (`exam-…-info`); раздел «По жалобе» — раскрыт, остальные — свёрнуты
  const exams = () => pt.locator('[data-testid^="exam-"]:not([data-testid$="-info"])').count();
  const shown = await exams();
  const focusOpen = await pt.getByTestId('order-sec-focus').getAttribute('aria-expanded');
  // раскрытый раздел уходит из выборки свёрнутых — раскрываем всегда первый из оставшихся
  const closedSections = pt.locator('[data-testid^="order-sec-"][aria-expanded="false"]');
  for (let i = 0; i < 10 && (await closedSections.count()) > 0; i++) await closedSections.first().click();
  const all = await exams();
  check((await text(pt, 'visit-focus')).startsWith('Сверху — то, что относится к жалобе') && focusOpen === 'true' && all > shown && shown > 0
    && (await pt.locator('[data-testid^="likely-"]').count()) > 0, `«Практикант»: «Назначить» — ${shown} в разделе «По жалобе», всего ${all}`);
  await pt.screenshot({ path: join(OUT, '19-trainee.png'), fullPage: true });
  // на фигуре — места без осмотров по жалобе бледнее (0.6.0)
  await tab(pt, 'examine');
  const dim = await pt.locator('[data-testid^="body-"][aria-expanded]').evaluateAll(els => els.map(el => Number(getComputedStyle(el).opacity) < 1));
  check((await text(pt, 'visit-focus')).startsWith('Ярче — места') && dim.some(Boolean) && dim.some(x => !x),
    `«Практикант»: «Осмотреть» — мест ярко ${dim.filter(x => !x).length}, бледнее ${dim.filter(Boolean).length}`);
  await pt.screenshot({ path: join(OUT, '19-trainee-examine.png') });
  await tc.close();
  // подсказка «Практиканту» (часть 94, spec 2026-10-trainee-hint): при боли в животе — «проверено N из M важного; не
  // исключены K опасных причин»; касание — доска гипотез: какие и чем проверить, опасную — в ряд гипотез
  const danger = traineeDangerSave();
  const dc = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await dc.addInitScript(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/shift.json', danger.save]);
  const pd = await dc.newPage();
  pd.on('pageerror', e => errors.push(String(e)));
  await pd.goto(`${base}/shift`);
  await pd.getByTestId(`queue-${danger.id}`).waitFor({ timeout: 15_000 });
  await pd.getByTestId('tab-pause').click();
  await pd.getByTestId(`queue-${danger.id}`).click();
  await visible(pd, 'visit-decide').waitFor({ timeout: 15_000 });
  const dangerStrip = await text(pd, 'danger-strip');
  check(/^Проверено \d+ из \d+ важного; не исключен[аы] \d+\sопасн/.test(dangerStrip), `«Практикант»: подсказка — ${dangerStrip}`);
  await pd.getByTestId('danger-strip').click();
  await pd.getByTestId('danger-card').waitFor({ timeout: 10_000 });
  const openCause = ((await pd.locator('[data-testid^="danger-add-"]').first().getAttribute('data-testid')) ?? '').slice('danger-add-'.length);
  const checks = await pd.locator('[data-testid^="danger-check-"]').count();
  check(openCause.startsWith('cond.') && checks > 0 && (await text(pd, 'danger-line')) === dangerStrip,
    `«Практикант»: доска — не исключена ${openCause}, проверить — ${checks}`);
  await pd.screenshot({ path: join(OUT, '19-trainee-danger.png') });
  await pd.getByTestId(`danger-add-${openCause}`).click();
  check((await pd.getByTestId(`hyp-${openCause}`).count()) === 1 && (await text(pd, `danger-add-${openCause}`)) === '✓ в ряду', `«Практикант»: опасная причина — в ряд гипотез, ${openCause}`);
  await dc.close();
  // операционная (spec 2026-09-chapter-2, часть 28): у вас пациент с аппендицитом — в решении
  // «В операционную» с операцией и койками; итог приёма — операция и палата; на обходе —
  // «идёт операция» и выписать нельзя; вечером — в итогах дня операционная
  const surg = surgerySave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', surg.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  await visible(page, 'visit-decide').click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-surgery').waitFor({ timeout: 5000 });
  const opOption = await text(page, 'setting-surgery');
  check(opOption.startsWith('В операционную') && opOption.includes('Аппендэктомия · коек свободно 4 из 4') && !(await page.getByTestId('setting-surgery').isDisabled()),
    `операционная, решение: ${opOption.replace(/\n/g, ' · ')}`);
  await page.getByTestId('setting-surgery').click();
  await page.screenshot({ path: join(OUT, '18-surgery-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  check((await text(page, 'visit-outcome')).includes('В операционную, после операции — в палату'), `операционная, итог приёма: ${await text(page, 'visit-outcome')}`);
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('rounds-open').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '18-surgery-map.png') });
  await page.getByTestId('rounds-open').click();
  await page.getByTestId(`round-op-${surg.id}`).waitFor({ timeout: 10_000 });
  const opLine = await text(page, `round-op-${surg.id}`);
  check(/^Идёт операция: аппендэктомия, до \d{2}:\d{2}$/.test(opLine) && await page.getByTestId(`round-discharge-${surg.id}`).isDisabled()
    && await page.getByTestId(`round-transfer-${surg.id}`).isDisabled(), `операционная, обход: ${opLine}; выписать и перевести нельзя`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '18-surgery-rounds.png'), fullPage: true });
  await page.goBack();
  await page.locator('[data-testid="shift-close-day-early"], [data-testid="shift-close-day"]').first().click();
  await page.getByTestId('summary-surgery').waitFor({ timeout: 10_000 });
  const opDay = await text(page, 'summary-surgery');
  check(opDay.includes('Операций: 1, в срок: 1.'), `операционная, итоги дня: ${opDay.replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(1500); // лист меню «Продолжить» ещё уезжает вниз (веб)
  await page.screenshot({ path: join(OUT, '18-surgery-summary.png'), fullPage: true });
  // палата интенсивной терапии (spec 2026-10-chapter-3, часть 38а): у вас анафилактический шок — в
  // решении «В ПИТ» со свободными койками под монитором; итог — лежит в ПИТ; на обходе — строка ПИТ
  const icuv = icuSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', icuv.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  await visible(page, 'visit-decide').click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-icu').waitFor({ timeout: 5000 });
  // кислород через маску (часть 38б) — своя группа в листе назначений; с вопросом 34 — сверху, если он есть в тактике
  // поставленного диагноза, иначе — в группе «Кислород», свёрнутой
  const o2top = (await page.getByTestId('tx-suggested').locator('[data-testid="tx-tx.oxygen_mask"]').count()) === 1;
  if (!o2top) await page.getByTestId('tx-sec-oxygen').click();
  check((await page.getByTestId('tx-tx.oxygen_mask').count()) === 1 && (o2top || (await page.getByText('Кислород', { exact: true }).count()) >= 1),
    `ПИТ, решение: «Кислород через маску» — ${o2top ? 'сверху, в выборе при диагнозе' : 'в группе «Кислород»'}`);
  const icuOption = await text(page, 'setting-icu');
  check(icuOption.startsWith('В ПИТ') && icuOption.includes('под монитором свободно 2 из 2') && !(await page.getByTestId('setting-icu').isDisabled()),
    `ПИТ, решение: ${icuOption.replace(/\n/g, ' · ')}`);
  await page.getByTestId('setting-icu').click();
  await page.screenshot({ path: join(OUT, '18-icu-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  check((await text(page, 'visit-outcome')).includes('Лежит в палате интенсивной терапии, под монитором'), `ПИТ, итог приёма: ${await text(page, 'visit-outcome')}`);
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('rounds-open').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '18-icu-map.png') });
  await page.getByTestId('rounds-open').click();
  await page.getByTestId(`round-icu-${icuv.id}`).waitFor({ timeout: 10_000 });
  check((await text(page, `round-icu-${icuv.id}`)) === 'Палата интенсивной терапии, под монитором', `ПИТ, обход: ${await text(page, `round-icu-${icuv.id}`)}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '18-icu-rounds.png'), fullPage: true });
  await page.goBack();
  // энциклопедия: операция — что лечит, где, бригада
  await page.goto(`${base}/encyclopedia/article/tx.appendectomy`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  // подписи разделов — прописными (стиль подписей), innerText отдаёт как на экране
  const team = (await visibleText(page, 'enc-block-team')).toLowerCase();
  check((await visibleText(page, 'enc-article-title')) === 'Аппендэктомия' && team === 'бригада' && (await visible(page, 'enc-block-treats').count()) === 1,
    `энциклопедия, операция: ${await visibleText(page, 'enc-article-title')} — что лечит, где, ${team}`);
  // перфорация (часть 28б): исходы по стадии — у операции, риск по часам — у болезни
  check((await visible(page, 'enc-block-outcomes').count()) === 1, 'энциклопедия, операция: исходы — без перфорации и с ней');
  await page.goto(`${base}/encyclopedia/article/cond.appendicitis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const risk = await page.locator('text=Перфорация без операции').first().isVisible().catch(() => false);
  check(risk, 'энциклопедия, аппендицит: «Перфорация без операции: за первые 36 ч — до 2 %…»');

  // кабинет УЗИ (spec 2026-09-chapter-2, часть 29): у вас пациент с аппендицитом, УЗИ сделано —
  // результат сектором и строкой; на карте — кабинет УЗИ; в энциклопедии — обследование и кабинет
  const usv = usSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', usv.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'result-us').waitFor({ timeout: 10_000 });
  await visible(page, 'result-us').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  const usBox = await visible(page, 'result-us').boundingBox();
  const usLine = await page.locator('text=утолщённый несжимаемый червеобразный отросток').first().isVisible().catch(() => false);
  check(usBox !== null && usBox.height > 150 && usLine, `УЗИ: результат в карте — сектором ${Math.round(usBox?.width ?? 0)} × ${Math.round(usBox?.height ?? 0)} и строкой «…утолщённый несжимаемый червеобразный отросток…»`);
  await page.screenshot({ path: join(OUT, '18-us-result.png'), fullPage: true });
  await page.goBack();
  await page.getByTestId('shift-clock').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(OUT, '18-us-map.png') });
  await page.goto(`${base}/encyclopedia/article/exam.us_abdomen`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const usAcc = await page.locator('text=чувствительность 76\u00a0%').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'УЗИ брюшной полости' && usAcc, `энциклопедия, УЗИ: ${await visibleText(page, 'enc-article-title')} — чувствительность 76 %, специфичность 95 %`);
  await page.goto(`${base}/encyclopedia/article/room.ultrasound`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  check((await visibleText(page, 'enc-article-title')) === 'Кабинет УЗИ', `энциклопедия, кабинет: ${await visibleText(page, 'enc-article-title')}`);

  // кабинет КТ (spec 2026-10-chapter-3, часть 40): у вас сотрясение с рвотой — КТ показана и сделана:
  // срез головы и «Крови внутри черепа нет»; после КТ — «Дома», в разборе место не ошибка; на карте —
  // кабинет КТ; в энциклопедии — кабинет, обследование и место после КТ
  const ctv = ctSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', ctv.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'result-ct').waitFor({ timeout: 10_000 });
  await visible(page, 'result-ct').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  const ctBox = await visible(page, 'result-ct').boundingBox();
  const ctLine = await page.locator('text=Крови внутри черепа нет').first().isVisible().catch(() => false);
  check(ctBox !== null && ctBox.height > 150 && Math.abs(ctBox.width - ctBox.height) < 2 && ctLine,
    `КТ: результат в карте — срезом ${Math.round(ctBox?.width ?? 0)} × ${Math.round(ctBox?.height ?? 0)} и строкой «Крови внутри черепа нет»`);
  await page.screenshot({ path: join(OUT, '20-ct-result.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.concussion').click();
  await visible(page, 'decision-to-plan').click();
  for (const tx of ['tx.screen_rest', 'tx.paracetamol']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-home').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const ctReview = await page.locator('body').innerText();
  check(ctReview.includes('Сотрясение головного мозга') && !/Недооценили тяжесть|Перестраховка/.test(ctReview),
    `КТ: после КТ без крови — «Дома», разбор — «${ctReview.replace(/\n/g, ' · ').slice(0, 260)}»`);
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('shift-clock').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(OUT, '20-ct-map.png') });
  await page.goto(`${base}/encyclopedia/article/room.ct`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  check((await visibleText(page, 'enc-article-title')) === 'Кабинет КТ', `энциклопедия, кабинет: ${await visibleText(page, 'enc-article-title')}`);
  await page.goto(`${base}/encyclopedia/article/exam.ct_head`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  check((await visibleText(page, 'enc-article-title')) === 'КТ головного мозга', `энциклопедия, КТ: ${await visibleText(page, 'enc-article-title')}`);
  await page.goto(`${base}/encyclopedia/article/cond.concussion`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const afterCt = await page.locator('text=После обследования «КТ головного мозга» — дома.').first().isVisible().catch(() => false);
  check(afterCt, 'энциклопедия, сотрясение: «После обследования «КТ головного мозга» — дома.»');

  // ишемический инсульт (spec 2026-10-chapter-3, часть 41а): у вас — привезённый скорой инсульт в окне,
  // он лежит в смотровой под монитором; в карте — NIHSS и КТ без крови, КТ-ангиография — среди
  // обследований; тромболизис у постели доступен, «В ПИТ»; в разборе — сроки инсульта и ни одного
  // замечания о лечении; в энциклопедии — острый период и тромболизис в окне
  const sv = strokeSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', sv.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const strokeCard = await page.locator('body').innerText();
  check(/По шкале инсульта NIH — \d+/.test(strokeCard) && strokeCard.includes('Крови внутри черепа нет'),
    `инсульт: в карте — NIHSS и КТ без крови («${strokeCard.replace(/\n/g, ' · ').slice(0, 240)}»)`);
  await showOrder(page, 'exam.cta_head');
  check((await visible(page, 'exam-exam.cta_head').count()) === 1, 'инсульт: «КТ-ангиография сосудов головы и шеи» — среди обследований');
  await page.screenshot({ path: join(OUT, '21-stroke-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.stroke_ischemic').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.thrombolysis_stroke').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.thrombolysis_stroke').isDisabled()) && (await text(page, 'tx-tx.thrombolysis_stroke')).includes('Тромболизис при ишемическом инсульте'),
    `инсульт, решение: тромболизис у постели под монитором — ${await text(page, 'tx-tx.thrombolysis_stroke')}`);
  await page.getByTestId('tx-tx.thrombolysis_stroke').click();
  await page.getByTestId('setting-icu').click();
  await page.screenshot({ path: join(OUT, '21-stroke-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const strokeReview = await page.locator('body').innerText();
  check(strokeReview.includes('Ишемический инсульт') && strokeReview.includes('Осмотр при подозрении на инсульт') && strokeReview.includes('Тест глотания при инсульте')
    && !/Не назначено|не показано|Окно закрылось|Недооценили тяжесть/.test(strokeReview),
    `инсульт: тромболизис и ПИТ, разбор — «${strokeReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '21-stroke-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.stroke_ischemic`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const settles = await page.locator('text=Острый период проходит под наблюдением в стационаре').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Ишемический инсульт' && settles, `энциклопедия, инсульт: ${await visibleText(page, 'enc-article-title')} — острый период в стационаре`);

  // транзиторная ишемическая атака (часть 41б): у вас — ТИА высокого риска, всё для шкалы проверено;
  // в карте — строка ABCD2 с баллами; два антиагреганта и «В ПИТ» — разбор без замечаний; в
  // энциклопедии — баллы шкалы и риск инсульта по группам
  const tv = tiaSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', tv.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const tiaCard = await cardText(page);
  check(tiaCard.includes('Шкала ABCD2 после транзиторной ишемической атаки') && /Риск инсульта выше — нужны два антиагреганта, ацетилсалициловая кислота и клопидогрел: \d\u00a0балл/.test(tiaCard),
    `ТИА: в карте — строка ABCD2 с баллами («${tiaCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await page.screenshot({ path: join(OUT, '21-tia-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.tia').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.aspirin_acs').waitFor({ timeout: 5000 });
  await page.getByTestId('tx-tx.aspirin_acs').click();
  await page.getByTestId('tx-tx.clopidogrel').click();
  await page.getByTestId('setting-icu').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const tiaReview = await page.locator('body').innerText();
  check(tiaReview.includes('Транзиторная ишемическая атака') && tiaReview.includes('Осмотр при подозрении на инсульт') && !/Не назначено|не показано|Недооценили тяжесть/.test(tiaReview),
    `ТИА: два антиагреганта и ПИТ, разбор — «${tiaReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '21-tia-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/rule.abcd2`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  // заголовки разделов на экране — заглавными, и innerText отдаёт их так же: порог — без учёта регистра
  const scale = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Шкала ABCD2 после транзиторной ишемической атаки' && scale.includes('Прошедшая слабость в руке и ноге · 2 балла') && /если баллов 4 и больше/i.test(scale),
    `энциклопедия, ABCD2: ${await visibleText(page, 'enc-article-title')} — баллы и порог`);
  await page.goto(`${base}/encyclopedia/article/cond.tia`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const strokeRisk = await page.locator('text=ишемический инсульт у 12').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Транзиторная ишемическая атака' && strokeRisk, `энциклопедия, ТИА: ${await visibleText(page, 'enc-article-title')} — риск инсульта по группам`);

  // внутримозговое кровоизлияние (часть 41в): у вас — привезённая скорой гематома до 30 см³; в карте — КТ с
  // кровью и гематомой в полушарии с объёмом, срез, «тромболизис нельзя» и правило об антикоагулянте; давление
  // в вену у постели, консультация нейрохирурга и «В ПИТ» — разбор без замечаний, со сроком нейрохирурга; в
  // энциклопедии — перевод при гематоме больше 30 см³
  const hv = ichSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', hv.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const ichCard = (await cardText(page)).replace(/\u00a0/g, ' ');
  check(ichCard.includes('Внутри черепа свежая кровь') && /Гематома в (правом|левом) полушарии — \d+ см³/.test(ichCard) && ichCard.includes('Тромболизис нельзя: кровь внутри черепа')
    && ichCard.includes('Антикоагулянтов не принимает — нейтрализовать нечего'),
    `ВМК: в карте — КТ с гематомой, «тромболизис нельзя» и правило об антикоагулянте («${ichCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(page, 'result-ct').scrollIntoViewIfNeeded();
  check((await visible(page, 'result-ct').boundingBox() ?? { height: 0 }).height > 150, 'ВМК: КТ — срезом головы');
  await page.screenshot({ path: join(OUT, '21-ich-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.ich').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.bp_iv').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.bp_iv').isDisabled()), `ВМК, решение: давление в вену у постели под монитором — ${await text(page, 'tx-tx.bp_iv')}`);
  await page.getByTestId('tx-tx.bp_iv').click();
  await page.getByTestId('tx-tx.nsg_consult').click();
  await page.getByTestId('setting-icu').click();
  await page.screenshot({ path: join(OUT, '21-ich-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const ichReview = await page.locator('body').innerText();
  check(ichReview.includes('Внутримозговое кровоизлияние') && ichReview.includes('Консультация нейрохирурга при кровоизлиянии') && !/Не назначено|не показано|вредно|Недооценили тяжесть/.test(ichReview),
    `ВМК: давление, нейрохирург и ПИТ, разбор — «${ichReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '21-ich-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.ich`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const ichWhere = await page.locator('text=При гематоме больше 30').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Внутримозговое кровоизлияние' && ichWhere, `энциклопедия, ВМК: ${await visibleText(page, 'enc-article-title')} — перевод при гематоме больше 30 см³`);

  // фибрилляция и трепетание предсердий (часть 42а): у вас — привезённое скорой трепетание меньше 48 часов; в
  // карте — ЭКГ с пилообразными волнами и лента, строка CHA₂DS₂-VASc с баллами; электрическая кардиоверсия у
  // постели, антикоагулянт и «Домой» — разбор без замечаний; в энциклопедии — шкала с возрастом полосами и
  // порогом по полу
  const af = afSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', af.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const afCard = (await cardText(page)).replace(/\u00a0/g, ' ');
  check(afCard.includes('Пилообразные волны F вместо зубцов P — трепетание предсердий') && afCard.includes('Шкала CHA₂DS₂-VASc при фибрилляции предсердий')
    && /Риск инсульта высокий — нужен антикоагулянт постоянно: \d балл/.test(afCard),
    `ФП: в карте — ЭКГ с трепетанием и строка CHA₂DS₂-VASc с баллами («${afCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(page, 'result-ecg').scrollIntoViewIfNeeded();
  check((await visible(page, 'result-ecg').boundingBox() ?? { height: 0 }).height > 100, 'ФП: ЭКГ — лентой');
  await page.screenshot({ path: join(OUT, '21-af-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.af').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.cardioversion').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.cardioversion').isDisabled()), `ФП, решение: кардиоверсия у постели под монитором — ${await text(page, 'tx-tx.cardioversion')}`);
  await page.getByTestId('tx-tx.cardioversion').click();
  await page.getByTestId('tx-tx.doac').click();
  await page.getByTestId('setting-home').click();
  await page.screenshot({ path: join(OUT, '21-af-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const afReview = await page.locator('body').innerText();
  check(afReview.includes('Фибрилляция и трепетание предсердий') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(afReview),
    `ФП: кардиоверсия, антикоагулянт и дом, разбор — «${afReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '21-af-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/rule.cha2ds2vasc`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const cha = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Шкала CHA₂DS₂-VASc при фибрилляции предсердий' && cha.includes('Возраст 65–74 года — 1 балл') && cha.includes('Женский пол — 1 балл')
    && /если баллов у мужчин 2 и больше, у женщин — 3 и больше/i.test(cha),
    `энциклопедия, CHA₂DS₂-VASc: ${await visibleText(page, 'enc-article-title')} — возраст полосами и порог по полу`);

  // наджелудочковая тахикардия (часть 42б): у вас — привезённый скорой приступ; в карте — ЭКГ с узкими
  // комплексами, пульс 150 и чаще, сердцебиение «ровно»; вагусные пробы и трифосаденин у постели под
  // монитором и «Домой» — разбор без замечаний; в энциклопедии — без монитора у постели ПИТ, у разряда —
  // спутники только при фибрилляции предсердий
  const svt = svtSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', svt.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const svtCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(svtCard.includes('комплексы QRS узкие, зубцов P перед ними нет — наджелудочковая тахикардия') && svtCard.includes('Пульс очень частый: 150 в минуту и чаще')
    && svtCard.includes('часто-часто и ровно'),
    `НЖТ: в карте — ЭКГ с узкими комплексами, пульс 150 и чаще, сердцебиение ровно («${svtCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(page, 'result-ecg').scrollIntoViewIfNeeded();
  check((await visible(page, 'result-ecg').boundingBox() ?? { height: 0 }).height > 100, 'НЖТ: ЭКГ — лентой');
  await page.screenshot({ path: join(OUT, '22-svt-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.svt').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.trifosadenine').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.trifosadenine').isDisabled()), `НЖТ, решение: трифосаденин у постели под монитором — ${await text(page, 'tx-tx.trifosadenine')}`);
  await page.getByTestId('tx-tx.vagal').click();
  await page.getByTestId('tx-tx.trifosadenine').click();
  await page.getByTestId('setting-home').click();
  await page.screenshot({ path: join(OUT, '22-svt-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const svtReview = await page.locator('body').innerText();
  check(svtReview.includes('Пароксизмальная наджелудочковая тахикардия') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(svtReview),
    `НЖТ: вагусные пробы, трифосаденин и дом, разбор — «${svtReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '22-svt-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.svt`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const svtArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Пароксизмальная наджелудочковая тахикардия'
    && svtArticle.includes('Без монитора с дефибриллятором у постели — палата интенсивной терапии.'),
    `энциклопедия, НЖТ: ${await visibleText(page, 'enc-article-title')} — без монитора у постели ПИТ`);
  await page.goto(`${base}/encyclopedia/article/tx.cardioversion`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const cvArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(cvArticle.includes('Только при') && cvArticle.includes('Фибрилляция и трепетание предсердий'),
    `энциклопедия, кардиоверсия: спутники — только при фибрилляции предсердий`);

  // АВ-блокада (часть 42в): у вас — полная блокада с широким выскальзывающим ритмом и низким давлением; в
  // карте — ЭКГ с широкими редкими комплексами, пульс реже 50 и давление ниже 90; наружная стимуляция у
  // постели под монитором и «Вызвать скорую» — перевод на кардиостимулятор, разбор без замечаний; в
  // энциклопедии — перевод в центр и до перевода одно из по виду блокады
  const avb = avbSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', avb.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const avbCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(avbCard.includes('комплексы широкие и редкие — полная АВ-блокада') && avbCard.includes('Пульс редкий: реже 50 в минуту')
    && avbCard.includes('Давление низкое: верхнее ниже 90'),
    `АВ-блокада: в карте — ЭКГ с широкими редкими комплексами, пульс реже 50, давление ниже 90 («${avbCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(page, 'result-ecg').scrollIntoViewIfNeeded();
  check((await visible(page, 'result-ecg').boundingBox() ?? { height: 0 }).height > 100, 'АВ-блокада: ЭКГ — лентой');
  await page.screenshot({ path: join(OUT, '23-avb-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.av_block').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.pacing_tc').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.pacing_tc').isDisabled()) && !(await page.getByTestId('tx-tx.atropine').isDisabled()),
    `АВ-блокада, решение: стимуляция и атропин у постели под монитором — ${await text(page, 'tx-tx.pacing_tc')}`);
  await page.getByTestId('tx-tx.pacing_tc').click();
  await page.getByTestId('setting-ambulance').click();
  await page.screenshot({ path: join(OUT, '23-avb-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const avbReview = await page.locator('body').innerText();
  check(avbReview.includes('АВ-блокада II–III степени') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(avbReview),
    `АВ-блокада: стимуляция и скорая, разбор — «${avbReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '23-avb-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.av_block`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const avbArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'АВ-блокада II–III степени' && avbArticle.includes('Обычно — скорая, перевод в центр.')
    && avbArticle.includes('при нестабильной гемодинамике и широких комплексах или Мобитц II — блокаде ниже узла'),
    `энциклопедия, АВ-блокада: ${await visibleText(page, 'enc-article-title')} — перевод в центр, до перевода по виду блокады`);

  // расслоение аорты (часть 43а): у вас — тип B; в карте — КТ-ангиография «расслоение типа B» и срез груди с
  // интимой в нисходящей аорте; морфин и бета-адреноблокатор в вену у постели под монитором, своя ПИТ — разбор
  // без замечаний; в энциклопедии — тип A на перевод, тромболизис опасен
  const ad = adSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', ad.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const adCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  // давление на обеих руках у этого больного почти одинаковое — без находок оно в «Известно» одной строкой
  check(adCard.includes('Отслоённая интима в нисходящей аорте, два просвета; восходящая не расслоена — расслоение типа B') && adCard.includes('Давление на обеих руках'),
    `расслоение аорты: в карте — КТ-ангиография с типом B и давление на обеих руках («${adCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(page, 'result-ct-chest').scrollIntoViewIfNeeded();
  check((await visible(page, 'result-ct-chest').boundingBox() ?? { height: 0 }).height > 150, 'расслоение аорты: КТ-ангиография — срезом груди');
  await page.screenshot({ path: join(OUT, '24-ad-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.aortic_dissection').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.morphine_iv').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.morphine_iv').isDisabled()) && !(await page.getByTestId('tx-tx.beta_blocker_iv').isDisabled()),
    `расслоение аорты, решение: морфин и бета-адреноблокатор в вену у постели под монитором — ${await text(page, 'tx-tx.beta_blocker_iv')}`);
  await page.getByTestId('tx-tx.morphine_iv').click();
  await page.getByTestId('tx-tx.beta_blocker_iv').click();
  await page.getByTestId('setting-icu').click();
  await page.screenshot({ path: join(OUT, '24-ad-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const adReview = await page.locator('body').innerText();
  check(adReview.includes('Расслоение аорты') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(adReview),
    `расслоение аорты: морфин, бета-адреноблокатор и ПИТ, разбор — «${adReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '24-ad-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.aortic_dissection`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const adArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Расслоение аорты' && adArticle.includes('При расслоении восходящей аорты (тип A) — скорая, перевод в центр.')
    && adArticle.includes('Тромболизис при инфаркте'),
    `энциклопедия, расслоение аорты: ${await visibleText(page, 'enc-article-title')} — тип A на перевод, тромболизис опасен`);

  // ТЭЛА (часть 43б): у вас — низкий риск; в карте — жалоба на внезапную одышку, КТ-ангиография с дефектами наполнения
  // и срез груди с тромбами, sPESI 0 — «лечить дома»; ПОАК и «Домой» — разбор без замечаний; в энциклопедии — место по
  // sPESI, из кабинета без монитора — в стационар
  const pe = peSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', pe.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const peCard = (await cardText(page)).replace(/\u00a0/g, ' ');
  check(/Вдруг стало нечем дышать|Резко начала? задыхаться/.test(peCard) && peCard.includes('Дефекты наполнения')
    && peCard.includes('0 баллов: риск низкий — можно лечить дома пероральным антикоагулянтом'),
    `ТЭЛА: в карте — внезапная одышка, тромбы на КТ-ангиографии и sPESI 0 («${peCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(page, 'result-ct-chest').scrollIntoViewIfNeeded();
  check((await visible(page, 'result-ct-chest').boundingBox() ?? { height: 0 }).height > 150, 'ТЭЛА: КТ-ангиография — срезом груди');
  await page.screenshot({ path: join(OUT, '25-pe-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.pe').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.doac').waitFor({ timeout: 5000 });
  await page.getByTestId('tx-tx.doac').click();
  await page.getByTestId('setting-home').click();
  await page.screenshot({ path: join(OUT, '25-pe-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const peReview = await page.locator('body').innerText();
  check(peReview.includes('Тромбоэмболия лёгочной артерии') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(peReview),
    `ТЭЛА низкого риска: ПОАК и «Домой», разбор — «${peReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '25-pe-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.pe`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const peArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Тромбоэмболия лёгочной артерии' && peArticle.includes('При sPESI 1 балл и больше — в стационаре.')
    && peArticle.includes('Без монитора с дефибриллятором у постели — в стационаре.'),
    `энциклопедия, ТЭЛА: ${await visibleText(page, 'enc-article-title')} — место по sPESI, без монитора — в стационар`);

  // острая декомпенсация сердечной недостаточности (часть 43в): у вас — отёк лёгких; в карте — хрипы над всеми полями,
  // NT-proBNP выше порога и снимок груди с «крыльями бабочки»; фуросемид и нитроглицерин в вену, CPAP, НМГ и «В ПИТ» —
  // разбор без замечаний; в энциклопедии — ПИТ по признакам и вред мочегонного у «холодной»
  const hf = adhfSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', hf.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const hfCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(hfCard.includes('NT-proBNP выше порога для возраста') && hfCard.includes('«крыльями бабочки»') && hfCard.includes('Над всеми полями обоих лёгких — влажные хрипы'),
    `ОДСН: в карте — NT-proBNP, отёк лёгких на снимке и хрипы над всеми полями («${hfCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(page, 'result-xray').scrollIntoViewIfNeeded();
  check((await visible(page, 'result-xray').boundingBox() ?? { height: 0 }).height > 150, 'ОДСН: рентген груди — снимком');
  await page.screenshot({ path: join(OUT, '26-adhf-card.png'), fullPage: true });
  // разметка находок (spec 2026-11-xray-marks): у «Студента» в снимке крупно отёк обведён и подписан сразу, задачи нет
  await visible(page, 'result-open').click();
  await page.getByTestId('viewer').waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);
  check(await page.getByTestId('viewer-mark-img.cxr_edema').isVisible() && (await page.getByTestId('viewer-task').count()) === 0,
    `ОДСН, «Студент»: в снимке крупно — контур «${await page.getByTestId('viewer-mark-img.cxr_edema').innerText().catch(() => '—')}», задачи нет`);
  await page.screenshot({ path: join(OUT, '26-adhf-xray-marks.png') });
  await page.getByTestId('viewer-close').click();
  await page.getByTestId('viewer').waitFor({ state: 'detached', timeout: 5000 });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.adhf').click();
  await visible(page, 'decision-to-plan').click();
  for (const tx of ['tx.furosemide_iv', 'tx.nitroglycerin_iv', 'tx.cpap', 'tx.lmwh']) {
    await page.getByTestId(`tx-${tx}`).waitFor({ timeout: 5000 });
    await page.getByTestId(`tx-${tx}`).click();
  }
  await page.getByTestId('setting-icu').click();
  await page.screenshot({ path: join(OUT, '26-adhf-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const hfReview = await page.locator('body').innerText();
  // подпись карточки — заглавными: innerText отдаёт текст с преобразованием регистра
  check(await visible(page, 'visit-images').isVisible() && /что было на снимках/i.test(hfReview) && hfReview.includes('Отёк лёгких'),
    'ОДСН: в разборе — «Что было на снимках», отёк обведён и подписан');
  check(hfReview.includes('Острая декомпенсация сердечной недостаточности') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(hfReview),
    `ОДСН с отёком лёгких: фуросемид, нитроглицерин, CPAP, НМГ и ПИТ, разбор — «${hfReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '26-adhf-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.adhf`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const hfArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Острая декомпенсация сердечной недостаточности'
    && hfArticle.includes('При отёке лёгких, гипоперфузии, частоте дыхания выше 25 или сатурации ниже 90 % — палата интенсивной терапии.')
    && hfArticle.includes('при гипоперфузии — холодной влажной коже'),
    `энциклопедия, ОДСН: ${await visibleText(page, 'enc-article-title')} — ПИТ по признакам, лечение по формам`);

  // задача «Найдите на снимке» (spec 2026-11-xray-marks): тот же больной у «Врача» — контуров сразу нет; игрок касается
  // места находки: попал — «Нашли сами», строка карты отмечена; «Показать» — промах, контур виден
  const hfDoc = adhfSave('doctor');
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', hfDoc.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  await visible(page, 'result-open').scrollIntoViewIfNeeded();
  await visible(page, 'result-open').click();
  await page.getByTestId('viewer').waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);
  check(await page.getByTestId('viewer-find').isVisible() && (await page.getByTestId('viewer-mark-img.cxr_edema').count()) === 0,
    'ОДСН, «Врач»: в снимке крупно — «Найдите на снимке», контуров сразу нет');
  // места находок в долях снимка: отёк — «крыло» у правого корня, застой — правый корень, большое сердце — его тень
  const spots: Record<string, [number, number]> = { 'Отёк лёгких': [0.355, 0.43], 'Застой': [0.43, 0.41], 'Большое сердце': [0.565, 0.585] };
  const field = (await page.getByTestId('viewer-picture').boundingBox())!;
  const pw = Math.min(field.width, field.height / 1.1), ph = pw * 1.1;
  const at = ([x, y]: [number, number]) => ({ x: field.x + (field.width - pw) / 2 + x * pw, y: field.y + (field.height - ph) / 2 + y * ph });
  let hitLabel = '';
  for (let k = 0; k < 3 && (await page.getByTestId('viewer-find').count()) > 0; k++) {
    await page.getByTestId('viewer-find').click();
    const ask = await page.getByTestId('viewer-ask').innerText();
    const label = Object.keys(spots).find(l => ask.includes(l));
    if (label && !hitLabel) {
      const pt = at(spots[label]);
      // вопрос включает жест касания, а в вебе обработчик жеста обновляется не сразу: касание быстрее 100 мс после
      // вопроса уходит старому, выключенному (на экране с плотностью 2 — каждый раз). Человек так быстро не касается —
      // ждём, как он
      await page.waitForTimeout(300);
      await page.mouse.click(pt.x, pt.y);
      await page.waitForTimeout(700);
      if ((await page.getByTestId('viewer-said').innerText()).startsWith('Нашли сами')) hitLabel = label;
    } else {
      await page.getByTestId('viewer-reveal').click();
    }
  }
  const viewerText = await page.getByTestId('viewer').innerText();
  check(hitLabel !== '' && viewerText.includes('Все находки снимка показаны') && viewerText.includes('нашли сами'),
    `ОДСН, «Врач»: показали сами «${hitLabel}», остальное — «Показать»; после — все контуры`);
  await page.screenshot({ path: join(OUT, '26-adhf-xray-find.png') });
  await page.getByTestId('viewer-close').click();
  await page.getByTestId('viewer').waitFor({ state: 'detached', timeout: 5000 });
  check((await page.locator('body').innerText()).includes('нашли сами'), 'ОДСН, «Врач»: строка снимка в карте — «нашли сами»');

  // гипертонический криз (часть 43г): у вас — энцефалопатия; в карте — «Давление очень высокое: 180/110 и выше»,
  // оглушение по шкале Глазго и глазное дно; препарат в вену и «В ПИТ» — разбор без замечаний; в энциклопедии — ПИТ у
  // криза, у подъёма без поражения органов — дома, а препарат в вену опасен
  const htn = crisisSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', htn.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const htnCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(htnCard.includes('Давление очень высокое: 180/110 и выше') && htnCard.includes('умеренное оглушение') && /[Гг]лазно[ем] дн/.test(htnCard),
    `Криз: в карте — давление 180/110 и выше, оглушение и глазное дно («${htnCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await page.screenshot({ path: join(OUT, '27-crisis-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.hypertensive_crisis').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.bp_iv').waitFor({ timeout: 5000 });
  await page.getByTestId('tx-tx.bp_iv').click();
  await page.getByTestId('setting-icu').click();
  await page.screenshot({ path: join(OUT, '27-crisis-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const htnReview = await page.locator('body').innerText();
  await checkGrade(page, 'defensibility', 'Обоснованность', ['A', 'B'], 'криз');
  check(htnReview.includes('Гипертонический криз') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(htnReview),
    `Криз с энцефалопатией: препарат в вену и ПИТ, разбор — «${htnReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '27-crisis-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.hypertensive_crisis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const htnArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Гипертонический криз' && htnArticle.includes('Обычно — палата интенсивной терапии.')
    && htnArticle.includes('При гипертонической энцефалопатии без действенного лечения'),
    `энциклопедия, криз: ${await visibleText(page, 'enc-article-title')} — ПИТ, течение по формам`);
  await page.goto(`${base}/encyclopedia/article/cond.bp_uncontrolled`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const urgencyArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Подъём давления без поражения органов' && urgencyArticle.includes('Обычно — дома.')
    && urgencyArticle.includes('Снижение давления препаратом в вену'),
    `энциклопедия, подъём без поражения органов: ${await visibleText(page, 'enc-article-title')} — дома, препарат в вену в «Опасно»`);

  // острый перикардит (часть 43д): у вас — низкого риска; в карте — боль, легче сидя с наклоном вперёд, подъём ST почти
  // во всех отведениях и лента, выпот на УЗИ сердца; ибупрофен, колхицин, ИПП и «Домой» — разбор без замечаний; в
  // энциклопедии — тампонада в ПИТ и пункция перикарда
  const peri = periSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', peri.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const periCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  // боль — словами больного: жалоба известна с прихода, расспрос её не повторяет
  check(/Сяду, наклонюсь вперёд — легче|Лёжа не могу, легче сидя/.test(periCard) && periCard.includes('Подъём ST почти во всех отведениях, вогнутый, депрессия PQ')
    && periCard.includes('Выпот в перикарде: листки расходятся'),
    `Перикардит: в карте — боль, легче сидя с наклоном вперёд, ЭКГ и выпот на УЗИ сердца («${periCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await visible(page, 'result-ecg').scrollIntoViewIfNeeded();
  check((await visible(page, 'result-ecg').boundingBox() ?? { height: 0 }).height > 100, 'Перикардит: ЭКГ — лентой');
  await page.screenshot({ path: join(OUT, '28-peri-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.pericarditis').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.colchicine').waitFor({ timeout: 5000 });
  for (const tx of ['tx.ibuprofen', 'tx.colchicine', 'tx.ppi']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-home').click();
  await page.screenshot({ path: join(OUT, '28-peri-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const periReview = await page.locator('body').innerText();
  await checkGrade(page, 'defensibility', 'Обоснованность', ['A', 'B'], 'перикардит');
  check(periReview.includes('Острый перикардит') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(periReview),
    `Перикардит низкого риска: ибупрофен, колхицин, ИПП и домой, разбор — «${periReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '28-peri-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.pericarditis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const periArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Острый перикардит' && periArticle.includes('Обычно — дома.')
    && periArticle.includes('При тампонаде — палата интенсивной терапии.') && periArticle.includes('Пункция перикарда под контролем УЗИ'),
    `энциклопедия, перикардит: ${await visibleText(page, 'enc-article-title')} — дома, тампонада в ПИТ, пункция`);

  // гипогликемия (часть 44а): у вас — тяжёлая от сульфонилмочевины; в карте — спутанность словами родных, глюкоза ниже
  // 3,0 и «пьёт таблетки сульфонилмочевины»; декстроза в вену струйно и капельно, «В ПИТ» — разбор без замечаний; в
  // энциклопедии — тяжёлая на скорой, быстрые углеводы при ней — в «Опасно»
  const hypo = hypoSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', hypo.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const hypoCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(/заговариваться|отвечает невпопад/.test(hypoCard) && /Глюкоза \d,\d ммоль\/л — гипогликемия/.test(hypoCard) && hypoCard.includes('Пьёт таблетки сульфонилмочевины'),
    `Гипогликемия: в карте — спутанность, глюкоза ниже 3,0 и сульфонилмочевина («${hypoCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  await page.screenshot({ path: join(OUT, '29-hypo-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.hypoglycemia').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.dextrose_iv').waitFor({ timeout: 5000 });
  for (const tx of ['tx.dextrose_iv', 'tx.dextrose_infusion']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-icu').click();
  await page.screenshot({ path: join(OUT, '29-hypo-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const hypoReview = await page.locator('body').innerText();
  await checkGrade(page, 'defensibility', 'Обоснованность', ['A', 'B'], 'гипогликемия');
  check(hypoReview.includes('Гипогликемия') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(hypoReview),
    `Гипогликемия от сульфонилмочевины: декстроза струйно и капельно, ПИТ, разбор — «${hypoReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  await page.screenshot({ path: join(OUT, '29-hypo-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.hypoglycemia`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const hypoArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Гипогликемия' && hypoArticle.includes('При тяжёлом течении — скорая, больница.')
    && hypoArticle.includes('Быстрые углеводы внутрь') && hypoArticle.includes('Декстроза капельно'),
    `энциклопедия, гипогликемия: ${await visibleText(page, 'enc-article-title')} — тяжёлая на скорой, углеводы и капельница`);

  // невропатия лицевого нерва (часть 44б): у вас — умеренная, в первые 72 часа, глаз не закрывается; невролог
  // нашёл парез всей половины лица, и лоб, — в сроках только осмотр, без КТ и теста глотания; преднизолон внутрь,
  // искусственная слеза, домой — разбор без замечаний; в энциклопедии — дома, при тяжёлой в первые 72 часа — палата
  const bell = bellSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', bell.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const bellCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(/Перекосило лицо|Лицо вдруг стало кривым/.test(bellCard) && /Слаба вся половина лица (справа|слева), и лоб/.test(bellCard)
    && /Глаз (справа|слева) не закрывается до конца/.test(bellCard),
    `Невропатия лицевого нерва: в карте — перекошенное лицо, парез всей половины с лбом, глаз не закрывается («${bellCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  const bellTarget = await text(page, 'visit-target-0');
  check(/^Осмотр при подозрении на инсульт — через \d+\u00a0мин после прихода, в срок$/.test(bellTarget) && (await page.getByTestId('visit-target-1').count()) === 0,
    `невропатия: в сроках только осмотр — «${bellTarget}», без КТ и теста глотания`);
  await page.screenshot({ path: join(OUT, '30-bell-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.bell_palsy').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.steroid_systemic_short').waitFor({ timeout: 5000 });
  for (const tx of ['tx.steroid_systemic_short', 'tx.eye_lubricant']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-home').click();
  await page.screenshot({ path: join(OUT, '30-bell-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const bellReview = await page.locator('body').innerText();
  await checkGrade(page, 'defensibility', 'Обоснованность', ['A', 'B'], 'невропатия');
  check(bellReview.includes('Невропатия лицевого нерва') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть|КТ (или МРТ )?при подозрении на инсульт/.test(bellReview),
    `Невропатия лицевого нерва: преднизолон внутрь, искусственная слеза, домой — разбор «${bellReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  const bellLine = await text(page, 'visit-target-line-0');
  check((await text(page, 'visit-targets-grade')) === 'A' && /^• Осмотр при подозрении на инсульт: через \d+\u00a0мин после прихода — в срок$/.test(bellLine)
    && (await page.getByTestId('visit-target-line-1').count()) === 0, `невропатия, сроки в разборе: ${bellLine}`);
  await page.screenshot({ path: join(OUT, '30-bell-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.bell_palsy`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const bellArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Невропатия лицевого нерва' && bellArticle.includes('Обычно — дома.')
    && bellArticle.includes('При тяжёлом течении в первые 72 часа — в стационаре.') && bellArticle.includes('Искусственная слеза днём, гель на ночь'),
    `энциклопедия, невропатия: ${await visibleText(page, 'enc-article-title')} — дома, тяжёлая в первые 72 часа — в стационаре, слеза и гель`);

  // эпилептический статус (часть 44в): у вас — больной эпилепсией, судороги не прекращаются; в сроках —
  // противосудорожное за 5 минут от прихода; диазепам или мидазолам и «В ПИТ» — разбор без замечаний, срок — в
  // срок; в энциклопедии — ПИТ у статуса, дома или в стационаре у приступа
  const status = statusSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', status.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'visit-decide').waitFor({ timeout: 10_000 });
  const statusCard = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check(/Судороги не прекращаются|Приступы идут один за другим/.test(statusCard),
    `Эпилептический статус: в карте — судороги не прекращаются («${statusCard.replace(/\n/g, ' · ').slice(0, 300)}»)`);
  const statusTarget = await text(page, 'visit-target-0');
  check(/^Противосудорожное при эпилептическом статусе — в первые 5\u00a0минут; с прихода — \d+\u00a0мин$/.test(statusTarget),
    `статус: в сроках — противосудорожное за 5 минут — «${statusTarget}»`);
  await page.screenshot({ path: join(OUT, '31-status-card.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.status_epilepticus').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.benzodiazepine').waitFor({ timeout: 5000 });
  await page.getByTestId('tx-tx.benzodiazepine').click();
  await page.getByTestId('setting-icu').click();
  await page.screenshot({ path: join(OUT, '31-status-decision.png'), fullPage: true });
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const statusReview = await page.locator('body').innerText();
  await checkGrade(page, 'defensibility', 'Обоснованность', ['A', 'B'], 'эпилептический статус');
  check(statusReview.includes('Эпилептический статус') && !/[Нн]е назначено|не показано|вредно|Недооценили тяжесть/.test(statusReview),
    `Эпилептический статус: бензодиазепин и ПИТ — разбор «${statusReview.replace(/\n/g, ' · ').slice(0, 300)}»`);
  const statusLine = await text(page, 'visit-target-line-0');
  check((await text(page, 'visit-targets-grade')) === 'A' && /^• Противосудорожное при эпилептическом статусе: через \d+\u00a0мин после прихода — в срок$/.test(statusLine),
    `статус, сроки в разборе: ${statusLine}`);
  await page.screenshot({ path: join(OUT, '31-status-review.png'), fullPage: true });
  await page.goto(`${base}/encyclopedia/article/cond.status_epilepticus`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const statusArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Эпилептический статус' && statusArticle.includes('Обычно — палата интенсивной терапии.')
    && statusArticle.includes('Диазепам в вену медленно или мидазолам в мышцу') && statusArticle.includes('Вальпроевая кислота в вену'),
    `энциклопедия, статус: ${await visibleText(page, 'enc-article-title')} — ПИТ, бензодиазепин, вальпроевая кислота`);
  await page.goto(`${base}/encyclopedia/article/cond.seizure`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const seizureArticle = (await page.locator('body').innerText()).replace(/\u00a0/g, ' ');
  check((await visibleText(page, 'enc-article-title')) === 'Судорожный приступ' && seizureArticle.includes('При первом в жизни приступе — в стационаре.')
    && seizureArticle.includes('Нужна ли КТ при судорожном приступе') && seizureArticle.includes('Свой противоэпилептический препарат — без пропусков'),
    `энциклопедия, приступ: ${await visibleText(page, 'enc-article-title')} — стационар при первом, правило КТ, свой препарат`);

  // хирургия живота (spec 2026-09-chapter-2, часть 30): со смотровой приёмного больница принимает
  // и хирургию — у вас больной острым холециститом; УЗИ — желчный пузырь с камнями и толстой
  // стенкой; в выборе диагноза — колика, холецистит, панкреатит; в энциклопедии — срок операции
  const gall = gallSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', gall.save]);
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-sandbox').click();
  await page.getByTestId('restart-continue').click();
  await page.getByTestId('shift-continue').waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId('shift-continue').click();
  await visible(page, 'result-us').waitFor({ timeout: 10_000 });
  await visible(page, 'result-us').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  const gbBox = await visible(page, 'result-us').boundingBox();
  const gbStones = await page.locator('text=конкременты с акустической тенью').first().isVisible().catch(() => false);
  const gbWall = await page.locator('text=Стенка желчного пузыря утолщена').first().isVisible().catch(() => false);
  check(gbBox !== null && gbBox.height > 150 && gbStones && gbWall,
    `холецистит: УЗИ — сектором ${Math.round(gbBox?.width ?? 0)} × ${Math.round(gbBox?.height ?? 0)}, строки «конкременты с акустической тенью» и «стенка утолщена»`);
  await page.screenshot({ path: join(OUT, '19-gall-us.png'), fullPage: true });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.cholecystitis').waitFor({ timeout: 10_000 });
  const surgicalDx = (await Promise.all(['cond.cholecystitis', 'cond.biliary_colic', 'cond.pancreatitis'].map(id => visible(page, `dx-${id}`).count()))).every(n => n === 1);
  check(surgicalDx && (await visible(page, 'dx-cond.cholelithiasis').count()) === 0, 'холецистит: в выборе диагноза — желчная колика, острый холецистит, острый панкреатит; камни без приступа — нет');
  const ulcerDx = (await Promise.all(['cond.perforated_ulcer', 'cond.ulcer_bleeding', 'cond.strangulated_hernia'].map(id => visible(page, `dx-${id}`).count()))).every(n => n === 1);
  check(ulcerDx, 'хирургия живота (0.0.49): в выборе диагноза — прободная язва, язвенное кровотечение, ущемлённая паховая грыжа');
  check((await visible(page, 'dx-cond.adhesive_sbo').count()) === 1, 'хирургия живота (0.0.50): в выборе диагноза — спаечная кишечная непроходимость');
  const colicDx = (await Promise.all(['cond.renal_colic', 'cond.paraproctitis'].map(id => visible(page, `dx-${id}`).count()))).every(n => n === 1);
  check(colicDx, 'хирургия приёмного (0.0.51): в выборе диагноза — почечная колика и острый парапроктит');
  check((await visible(page, 'dx-cond.diverticulitis').count()) === 1, 'хирургия приёмного (0.0.52): в выборе диагноза — острый дивертикулит');
  await visible(page, 'dx-cond.cholecystitis').click();
  await page.screenshot({ path: join(OUT, '19-gall-decision.png'), fullPage: true });
  await visible(page, 'decision-to-plan').click();
  await visible(page, 'decision-diagnosis').waitFor({ timeout: 5000 });
  check((await visibleText(page, 'decision-diagnosis')).includes('Острый холецистит'), `холецистит: диагноз — ${await visibleText(page, 'decision-diagnosis')}`);
  await page.goto(`${base}/encyclopedia/article/cond.cholecystitis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const window72 = await page.locator('text=в первые 72\u00a0ч от начала болезни').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Острый холецистит' && window72, `энциклопедия, холецистит: ${await visibleText(page, 'enc-article-title')} — операция в первые 72 ч от начала болезни`);
  await page.goto(`${base}/encyclopedia/article/cond.pancreatitis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  check((await visibleText(page, 'enc-article-title')) === 'Острый панкреатит', `энциклопедия, панкреатит: ${await visibleText(page, 'enc-article-title')}`);
  // прободная язва (0.0.49): операция в первые 2 ч, позже суток — давняя перфорация; у ушивания —
  // цена каждого часа ожидания
  await page.goto(`${base}/encyclopedia/article/cond.perforated_ulcer`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const window2 = await page.locator('text=в первые 2\u00a0ч после поступления').first().isVisible().catch(() => false);
  const after24 = await page.locator('text=Позже 24\u00a0ч от начала болезни — давняя перфорация').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Прободная язва' && window2 && after24,
    `энциклопедия, прободная язва: ${await visibleText(page, 'enc-article-title')} — ушивание в первые 2 ч, позже суток — давняя перфорация`);
  await page.goto(`${base}/encyclopedia/article/tx.ulcer_suture`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const perHour = await page.locator('text=Каждый час от поступления до операции выживаемость ниже на 2,4\u00a0%.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Ушивание прободной язвы' && perHour, 'энциклопедия, ушивание: каждый час ожидания — выживаемость ниже на 2,4 %');
  // спаечная непроходимость (0.0.50): без показаний к экстренной — в палате, операция не позже 72 ч;
  // некроз — при ишемии кишки через 6 ч; у грыжи условие словами, а не «yes»
  await page.goto(`${base}/encyclopedia/article/cond.adhesive_sbo`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const observe72 = await page.locator('text=не помогло — операция не позже 72\u00a0ч после поступления').first().isVisible().catch(() => false);
  const necrosis = await page.locator('text=При ишемии кишки позже 6\u00a0ч от начала болезни — некроз кишки.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Спаечная кишечная непроходимость' && observe72 && necrosis,
    `энциклопедия, непроходимость: ${await visibleText(page, 'enc-article-title')} — наблюдение до 72 ч, некроз при ишемии через 6 ч`);
  await page.goto(`${base}/encyclopedia/article/cond.strangulated_hernia`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const herniaWhen = await page.locator('text=при непроходимости кишки').first().isVisible().catch(() => false);
  const herniaYes = await page.locator('text=(yes)').count();
  check(herniaWhen && herniaYes === 0, 'энциклопедия, ущемлённая грыжа: условие словами — «при непроходимости кишки», без «yes»');
  // почечная колика и парапроктит (0.0.51): колика — дома, с инфекцией — перевод, беременная — в
  // стационар; парапроктит — операция в первые 12 ч; УЗИ почек — в кабинете УЗИ
  await page.goto(`${base}/encyclopedia/article/cond.renal_colic`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const colicTransfer = await page.locator('text=При инфекции мочевых путей — скорая, перевод в центр.').first().isVisible().catch(() => false);
  const colicPregnancy = await page.locator('text=Если есть «Беременность» — в стационаре.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Почечная колика' && colicTransfer && colicPregnancy && (await page.locator('text=(yes)').count()) === 0,
    `энциклопедия, почечная колика: ${await visibleText(page, 'enc-article-title')} — с инфекцией перевод, беременная — в стационар`);
  await page.goto(`${base}/encyclopedia/article/cond.paraproctitis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const drainage12 = await page.locator('text=Операция — вскрытие и дренирование парапроктита: в первые 12\u00a0ч после поступления.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Острый парапроктит' && drainage12, 'энциклопедия, парапроктит: вскрытие и дренирование в первые 12 ч');
  await page.goto(`${base}/encyclopedia/article/exam.us_kidney`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const usRoom = await page.locator('text=Кабинет УЗИ').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'УЗИ почек и мочевых путей' && usRoom, 'энциклопедия, УЗИ почек: делают в кабинете УЗИ');
  // дивертикулит (0.0.52): где лечить — по форме, неосложнённый проходит сам; у операции — фамилия с большой буквы
  await page.goto(`${base}/encyclopedia/article/cond.diverticulitis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const bigAbscess = await page.locator('text=При абсцессе больше 3\u00a0см — скорая, перевод в центр.').first().isVisible().catch(() => false);
  const selfHeals = await page.locator('text=При неосложнённом — обычно проходит само.').first().isVisible().catch(() => false);
  const hartmann = await page.locator('text=Операция — резекция по Гартману: в первые 2\u00a0ч после поступления.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Острый дивертикулит' && bigAbscess && selfHeals && hartmann,
    `энциклопедия, дивертикулит: ${await visibleText(page, 'enc-article-title')} — большой абсцесс переводят, неосложнённый проходит сам, резекция по Гартману в первые 2 ч`);

  // энциклопедия: раздел «Шкалы», статья NEWS2 — баллы по показателям
  await page.goto(`${base}/encyclopedia/article/score.news2`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  check((await visibleText(page, 'enc-article-title')).startsWith('NEWS2'), `энциклопедия, шкала: ${await visibleText(page, 'enc-article-title')}`);
  // травма (0.0.54): правило решения — в «Шкалах и правилах»; у перелома — тактика по смещению
  await page.goto(`${base}/encyclopedia/article/rule.ottawa_ankle`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const snapNeeded = await page.locator('text=Снимок нужен').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Оттавские правила для голеностопа' && snapNeeded,
    `энциклопедия, правило: ${await visibleText(page, 'enc-article-title')} — «снимок нужен»`);
  await page.goto(`${base}/encyclopedia/article/cond.distal_radius_fracture`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const byShift = await page.locator('text=Первая линия, при смещении').first().isVisible().catch(() => false);
  const unstableOp = await page.locator('text=При нестабильном переломе — операция.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Перелом дистального отдела лучевой кости' && byShift && unstableOp,
    `энциклопедия, перелом лучевой: ${await visibleText(page, 'enc-article-title')} — репозиция при смещении, нестабильный — операция`);
  // травма (0.0.55): операция по смещению — у шейки бедра; правило для стопы
  await page.goto(`${base}/encyclopedia/article/cond.femoral_neck_fracture`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const hipWindow = await page.locator('text=Операция — эндопротезирование тазобедренного сустава: в первые 48 ч после поступления.').first().isVisible().catch(() => false);
  const hipScrews = await page.locator('text=Без смещения — остеосинтез шейки бедра винтами.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Перелом шейки бедра' && hipWindow && hipScrews,
    `энциклопедия, перелом шейки бедра: ${await visibleText(page, 'enc-article-title')} — эндопротез в первые 48 ч, без смещения — винты`);
  await page.goto(`${base}/encyclopedia/article/rule.ottawa_foot`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const footSnap = await page.locator('text=Снимок стопы нужен').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Оттавские правила для стопы' && footSnap,
    `энциклопедия, правило для стопы: ${await visibleText(page, 'enc-article-title')} — «снимок стопы нужен»`);
  // травма груди (0.2.0): место по количеству крови и по числу рёбер
  await page.goto(`${base}/encyclopedia/article/cond.traumatic_hemothorax`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const massive = await page.locator('text=При большом гемотораксе — операция.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Травматический гемоторакс' && massive,
    `энциклопедия, гемоторакс: ${await visibleText(page, 'enc-article-title')} — «при большом гемотораксе — операция»`);
  await page.goto(`${base}/encyclopedia/article/cond.rib_fracture`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const three = await page.locator('text=При переломе трёх и более рёбер — в стационаре.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Перелом рёбер' && three,
    `энциклопедия, перелом рёбер: ${await visibleText(page, 'enc-article-title')} — «при переломе трёх и более рёбер — в стационаре»`);
  // травма головы (0.2.1): правило КТ с дополнительными признаками; место — по показаниям к КТ
  await page.goto(`${base}/encyclopedia/article/rule.ct_head`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const twoMinor = await page.locator('text=Или не меньше двух из этих').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'КТ при лёгкой черепно-мозговой травме' && twoMinor,
    `энциклопедия, правило КТ: ${await visibleText(page, 'enc-article-title')} — «или не меньше двух из этих»`);
  await page.goto(`${base}/encyclopedia/article/cond.concussion`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const ctTransfer = await page.locator('text=При показаниях к КТ — скорая, перевод в центр.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Сотрясение головного мозга' && ctTransfer,
    `энциклопедия, сотрясение: ${await visibleText(page, 'enc-article-title')} — «при показаниях к КТ — скорая, перевод в центр»`);
  // раны (0.2.2): перерезанное сухожилие — перевод; обязательная профилактика при укусе
  await page.goto(`${base}/encyclopedia/article/cond.hand_wound`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const tendon = await page.locator('text=При перерезанном сухожилии — скорая, перевод в центр.').first().isVisible().catch(() => false);
  const prevent = await page.locator('text=Обязательная профилактика, при укусе').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Открытая рана кисти' && tendon && prevent,
    `энциклопедия, рана кисти: ${await visibleText(page, 'enc-article-title')} — перевод при перерезанном сухожилии, профилактика при укусе`);
  // колено (0.2.3): возраст «55 лет и старше» — признак правила; перелом надколенника со смещением — операция
  await page.goto(`${base}/encyclopedia/article/rule.ottawa_knee`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const kneeAge = await page.locator('text=Возраст 55 лет и старше — тоже основной признак.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Оттавские правила для колена' && kneeAge,
    `энциклопедия, правило для колена: ${await visibleText(page, 'enc-article-title')} — «возраст 55 лет и старше — тоже основной признак»`);
  await page.goto(`${base}/encyclopedia/article/cond.patella_fracture`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const patellaOp = await page.locator('text=При смещении — операция.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Перелом надколенника' && patellaOp,
    `энциклопедия, перелом надколенника: ${await visibleText(page, 'enc-article-title')} — «при смещении — операция»`);
  // ожог (0.2.4): при обширном — перевод в центр, до приезда скорой — капельница
  await page.goto(`${base}/encyclopedia/article/cond.burn`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const burnWhere = await page.locator('text=При обширном ожоге — скорая, перевод в центр.').first().isVisible().catch(() => false);
  const burnDrip = await page.locator('text=До приезда скорой, при обширном ожоге').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Термический ожог' && burnWhere && burnDrip,
    `энциклопедия, ожог: ${await visibleText(page, 'enc-article-title')} — перевод при обширном, «до приезда скорой» — капельница`);
  // вены ног (0.2.5): правило Уэллса — когда его не применяют; ТГВ — перевод при подвздошно-бедренном
  // и антикоагулянт до приезда скорой
  await page.goto(`${base}/encyclopedia/article/rule.wells_dvt`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const wellsNa = await page.locator('text=Не применяют, если есть').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Шкала Уэллса и D-димер при боли в ноге' && wellsNa,
    `энциклопедия, шкала Уэллса: ${await visibleText(page, 'enc-article-title')} — «не применяют, если есть»`);
  await page.goto(`${base}/encyclopedia/article/cond.dvt`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const dvtWhere = await page.locator('text=При подвздошно-бедренном тромбозе — скорая, перевод в центр.').first().isVisible().catch(() => false);
  const dvtPre = await page.locator('text=До приезда скорой, при подвздошно-бедренном тромбозе').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Тромбоз глубоких вен ноги' && dvtWhere && dvtPre,
    `энциклопедия, ТГВ: ${await visibleText(page, 'enc-article-title')} — перевод при подвздошно-бедренном, «до приезда скорой» — антикоагулянт`);
  // неотложное (0.2.6): ишемия ноги — путают с тромбозом вен, первая линия — гепарин; анафилактический
  // шок — эпинефрин; носовое кровотечение — при заднем источнике перевод
  await page.goto(`${base}/encyclopedia/article/cond.limb_ischemia`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const aliDvt = await page.locator('text=Тромбоз глубоких вен ноги').first().isVisible().catch(() => false);
  const aliHeparin = await page.locator('text=Гепарин натрия в вену').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Острая ишемия ноги' && aliDvt && aliHeparin,
    `энциклопедия, ишемия ноги: ${await visibleText(page, 'enc-article-title')} — «с чем спутать» — тромбоз вен, первая линия — гепарин`);
  await page.goto(`${base}/encyclopedia/article/cond.anaphylaxis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const anaEpi = await page.locator('text=Эпинефрин в мышцу бедра').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Анафилактический шок' && anaEpi,
    `энциклопедия, анафилактический шок: ${await visibleText(page, 'enc-article-title')} — эпинефрин в мышцу бедра`);
  await page.goto(`${base}/encyclopedia/article/cond.epistaxis`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const noseWhere = await page.locator('text=При источнике в задних отделах носа — скорая, перевод в центр.').first().isVisible().catch(() => false);
  check((await visibleText(page, 'enc-article-title')) === 'Носовое кровотечение' && noseWhere,
    `энциклопедия, носовое кровотечение: ${await visibleText(page, 'enc-article-title')} — при заднем источнике перевод`);

  // кампания: карьера 1 → глава 1 — письма и задания; письмо наставника; смена открывается;
  // «Продолжить» в меню — карьера (spec 2026-09-campaign)
  await page.goto(base);
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('career-1').waitFor({ timeout: 10_000 });
  await page.getByTestId('career-1').click();
  // при начале карьеры — тот же «мягкий режим», что в настройках
  check((await page.getByTestId('career-soft').getAttribute('aria-checked')) === 'false', 'кампания: при начале карьеры — «Мягкий режим», выключен');
  // «Главы» (часть 93, spec 2026-10-short-chapters): по умолчанию «Как есть»; берём «Короче» — в первый день главы больные те
  // же (день обучения), задание «принять» — 25
  const asIs = await page.getByTestId('career-chapters-asis').getAttribute('aria-checked');
  await page.getByTestId('career-chapters-short').click();
  await page.getByTestId('career-begin').click();
  await page.getByTestId('chapter').waitFor({ timeout: 10_000 });
  const seenMission = await text(page, 'mission-seen');
  check((await text(page, 'chapter')).startsWith('Глава 1. Участок') && (await page.locator('[data-testid^="mission-"]').count()) === 5
    && asIs === 'true' && seenMission.includes('Принять 25 пациентов'),
    `кампания: глава 1 — ${(await text(page, 'chapter-day'))}, заданий ${await page.locator('[data-testid^="mission-"]').count()}; «Главы короче» — ${seenMission.replace(/\n/g, ' · ')}`);
  await page.getByTestId('letter-hello').click();
  await page.getByTestId('letter-text').waitFor({ timeout: 5000 });
  check((await text(page, 'letter-text')).startsWith('Здравствуйте, коллега'), 'кампания: письмо наставника');
  await page.screenshot({ path: join(OUT, '15-campaign-letter.png') });
  await page.getByTestId('letter-sheet-close').click();
  await page.getByTestId('letter-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '15-campaign-chapter.png'), fullPage: true });
  await page.getByTestId('sandbox-open').click();
  await skipToFirst(page);
  check(await page.getByTestId('clinic-map').isVisible(), 'кампания: смена в амбулатории посёлка');
  // первая смена главы — с наставником: подсказки по одной, в первой — «Без подсказок»
  const gotIt = async () => {
    await page.getByTestId('tip-sheet-close').click();
    await page.getByTestId('tip-sheet').waitFor({ state: 'detached', timeout: 5000 });
  };
  await page.getByTestId('shift-call').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 15_000 });
  check((await text(page, 'tip-text')).startsWith('Начните с жалоб') && await page.getByTestId('tip-off').isVisible(),
    'кампания: карта открылась — подсказка наставника «Сначала — расспрос», в первой — «Без подсказок»');
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, '16-campaign-tip.png') });
  await gotIt();
  await page.getByTestId('exam-exam.ask_onset').click();
  // у пациентки с циститом или пациента с ангиной после первого вопроса — своя подсказка
  await page.waitForTimeout(700);
  if (await page.getByTestId('tip-sheet').count()) await gotIt();
  await page.getByTestId('exam-exam.ask_general').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 5000 });
  check((await text(page, 'tip-text')).startsWith('Расспросили — осмотрите') && (await page.getByTestId('tip-off').count()) === 0,
    'кампания: два вопроса без осмотра — «Теперь — осмотр»');
  await gotIt();
  await page.getByTestId('visit-decide').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 5000 });
  check((await text(page, 'tip-text')).startsWith('Решение — в два шага'), 'кампания: первое «Решение» — подсказка');
  await gotIt();
  await page.locator('[data-testid^="hint-"]').first().click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-home').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 10_000 });
  check((await text(page, 'tip-text')).startsWith('Сравните свой путь'), 'кампания: первый разбор — подсказка');
  await gotIt();
  check(await page.getByTestId('visit-truth').isVisible(), 'кампания: подсказка закрыта — итог приёма на месте');
  await page.goto(base);
  await page.getByTestId('menu-continue').waitFor({ timeout: 10_000 });
  check((await text(page, 'menu-continue')).includes('Карьера 1: Глава 1. Участок'), `меню: «Продолжить» — ${(await text(page, 'menu-continue')).replace(/\n/g, ' · ')}`);
  // сводка карьеры (часть 102): глава, день и основные задания полосой
  const strip = await text(page, 'menu-career');
  check(strip.startsWith('Карьера 1') && strip.includes('Глава 1. Участок · день') && strip.includes('Основные задания') && /\d из 3/.test(strip),
    `меню: сводка карьеры — ${strip.replace(/\n/g, ' · ')}`);

  // глава 2 (spec 2026-09-chapter-2, часть 34): карьера 2 с выполненной главой 1 — «Перейти в
  // районную больницу», лист перехода; глава 2 — письма и задания; смена — в районной больнице
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/campaign-2.json', chapterDoneSave()]);
  await page.goto(base);
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('career-2').waitFor({ timeout: 10_000 });
  check((await text(page, 'career-2')).includes('Глава 1. Участок · день 3 · основные задания: 3 из 3'), `глава 2: карьера 2 — ${(await text(page, 'career-2')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('career-2').click();
  await page.getByTestId('career-continue').click();
  // итоги дня 3 — «Выполнено» и глава с кнопкой перехода
  await page.getByTestId('chapter-next').waitFor({ timeout: 10_000 });
  check((await text(page, 'summary-campaign')).includes('Выполнено: Три дня подряд без антибиотика'), 'глава 1: в итогах дня — выполненное задание');
  check((await text(page, 'chapter-complete')).includes('или перейти в следующую главу') && (await text(page, 'chapter-next')).startsWith('Перейти в районную больницу'),
    `глава 1 выполнена: ${(await text(page, 'chapter-next')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('chapter-next').click();
  await page.getByTestId('chapter-next-text').waitFor({ timeout: 5000 });
  check((await text(page, 'chapter-next-text')).includes('амбулатория в посёлке Заречный — останется в «Смене»'), 'глава 2: лист перехода — что будет новым, что останется');
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '15-chapter2-move.png') });
  await page.getByTestId('chapter-next-yes').click();
  await page.getByTestId('chapter-next-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(500);
  check((await text(page, 'chapter')).startsWith('Глава 2. Приёмное') && (await text(page, 'chapter-day')).startsWith('районная больница в Нижнеборске · перед первой сменой')
    && (await page.locator('[data-testid^="mission-"]').count()) === 5 && (await page.getByTestId('chapter-next').count()) === 0,
    `глава 2: ${(await text(page, 'chapter-day'))}, заданий ${await page.locator('[data-testid^="mission-"]').count()}`);
  check((await text(page, 'mission-triage')).includes('лучшая смена: 0 из 4') && (await text(page, 'mission-stay')).includes('0 из 10'), 'глава 2: ход заданий — скорая, выписанные подряд');
  // после перехода — экран главы с новой больницей, а не итоги прежней
  check((await page.getByTestId('summary-seen').count()) === 0 && (await text(page, 'sandbox-summary')).includes('600\u00a0000'),
    `глава 2: перед первой сменой — ${(await text(page, 'sandbox-summary'))}`);
  await page.getByTestId('letter-surgeon').click();
  await page.getByTestId('letter-text').waitFor({ timeout: 5000 });
  check((await text(page, 'letter-text')).startsWith('Здравствуйте. Я заведую хирургией') && (await text(page, 'letter-sheet')).includes('А. И. Зорин'), 'глава 2: письмо заведующего хирургией');
  await page.screenshot({ path: join(OUT, '15-chapter2-letter.png') });
  await page.getByTestId('letter-sheet-close').click();
  await page.getByTestId('letter-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '15-chapter2.png'), fullPage: true });
  await page.getByTestId('sandbox-open').click();
  await page.getByTestId('clinic-map').waitFor({ timeout: 10_000 });
  check(await page.getByTestId('clinic-map').isVisible(), 'глава 2: смена в районной больнице');
  // первая смена с наставником (часть 34б), сценарий chapter2: скорая → подсказка → сортировка →
  // смотровая → подсказка заведующего хирургией → «В операционную» → палата → обход с подсказкой
  const tipShown = async () => (await page.getByTestId('tip-text').count()) > 0;
  const gotTip = async () => {
    await page.getByTestId('tip-sheet-close').click();
    await page.getByTestId('tip-sheet').waitFor({ state: 'detached', timeout: 5000 });
  };
  // первая скорая с подсказкой может приехать и раньше нажатия
  await fastClock(page);
  check(await runClockUntil(page, tipShown), 'глава 2: первая скорая — в первые минуты смены');
  check((await text(page, 'tip-text')).startsWith('Скорая привезла человека — сначала лист передачи'), 'глава 2: привезли — подсказка «Лист передачи»');
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, '15-chapter2-tip.png') });
  await gotTip();
  await page.getByTestId('tab-pause').click();
  // привезённого зовём по имени в очереди: пришедший сам «красный» мог встать раньше
  const ambId = (await page.locator('[data-testid^="ambulance-"]').first().getAttribute('data-testid'))!.replace('ambulance-', '');
  await page.getByTestId(`ambulance-${ambId}`).click();
  await page.getByTestId('handover-reason').waitFor({ timeout: 5000 });
  await page.getByTestId('sort-red').click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByTestId(`queue-${ambId}`).waitFor({ timeout: 10_000 });
  await page.getByTestId(`queue-${ambId}`).click();
  await page.getByTestId('exam-exam.ask_onset').waitFor({ timeout: 30_000 });
  await page.getByTestId('exam-exam.ask_onset').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 5000 });
  check((await text(page, 'tip-text')).startsWith('При подозрении на аппендицит решает время') && (await text(page, 'tip-sheet')).includes('А. И. Зорин'),
    'глава 2: у привезённого с аппендицитом — подсказка заведующего хирургией');
  await gotTip();
  await visible(page, 'visit-decide').click();
  await page.getByTestId('dx-cond.appendicitis').click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-surgery').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  check((await text(page, 'visit-outcome')).includes('В операционную, после операции — в палату'), 'глава 2: аппендицит — в операционную, после операции — в палату');
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('rounds-open').waitFor({ timeout: 10_000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '15-chapter2-shift.png') });
  await page.getByTestId('rounds-open').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 10_000 });
  check((await text(page, 'tip-text')).startsWith('На обходе смотрите не на число суток'), 'глава 2: первый обход — подсказка «Обход»');
  await gotTip();
  check((await page.locator('[data-testid^="round-op-"]').count()) === 1, 'глава 2: на обходе — оперированный');
  await page.goBack();

  // глава 3 (spec 2026-10-chapter-3, часть 45а): карьера 3 с выполненной главой 2 и лежащим в палате —
  // «Открыть сосудистое отделение» сразу, выписки не ждут; лист перехода — та же больница, крыло и деньги на
  // него; глава 3 — письма заведующей и задания; на стройке участок шире: кабинет КТ встаёт в крыле
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/campaign-3.json', chapter2DoneSave()]);
  await page.goto(base);
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('career-3').waitFor({ timeout: 10_000 });
  check((await text(page, 'career-3')).includes('Глава 2. Приёмное'), `глава 3: карьера 3 — ${(await text(page, 'career-3')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('career-3').click();
  await page.getByTestId('career-continue').click();
  await page.getByTestId('chapter-next').waitFor({ timeout: 10_000 });
  check((await text(page, 'chapter-next')).startsWith('Открыть сосудистое отделение'), `глава 2 выполнена: ${(await text(page, 'chapter-next')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('chapter-next').click();
  await page.getByTestId('chapter-next-text').waitFor({ timeout: 5000 });
  check((await text(page, 'chapter-next-text')).includes('Участок прирастает крылом справа') && (await text(page, 'chapter-next-text')).includes('2\u00a0500\u00a0000'),
    `глава 3: лист перехода — ${(await text(page, 'chapter-next-text')).replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '15-chapter3-move.png') });
  await page.getByTestId('chapter-next-yes').click();
  await page.getByTestId('chapter-next-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(500);
  check((await text(page, 'chapter')).startsWith('Глава 3. Сердце и мозг') && (await text(page, 'chapter-day')).startsWith('сосудистое отделение районной больницы в Нижнеборске · перед первой сменой')
    && (await page.locator('[data-testid^="mission-"]').count()) === 7 && (await page.getByTestId('chapter-next').count()) === 0,
    `глава 3: ${(await text(page, 'chapter-day'))}, заданий ${await page.locator('[data-testid^="mission-"]').count()}`);
  // срок — без «подряд» (spec 2026-10-rules)
  check((await text(page, 'mission-ecg')).includes('0 из 5\u00a0больных') && !(await text(page, 'mission-ecg')).includes('подряд') && (await text(page, 'mission-ctRoom')).includes('пока нет'),
    `глава 3: ход заданий — срок без «подряд», кабинет КТ: ${(await text(page, 'mission-ecg')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('letter-minutes').click();
  await page.getByTestId('letter-text').waitFor({ timeout: 5000 });
  check((await text(page, 'letter-text')).startsWith('Здравствуйте. В нашем деле решают минуты') && (await text(page, 'letter-sheet')).includes('Е. В. Соколова'),
    'глава 3: письмо заведующей сосудистым отделением');
  await page.screenshot({ path: join(OUT, '15-chapter3-letter.png') });
  await page.getByTestId('letter-sheet-close').click();
  await page.getByTestId('letter-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '15-chapter3.png'), fullPage: true });
  await page.getByTestId('sandbox-build').click();
  await page.getByTestId('build-map').waitFor({ timeout: 10_000 });
  await page.getByTestId('build-tool-room').click();
  check(await page.getByTestId('room-type-room.icu').isVisible(), 'глава 3: на стройке — и палата интенсивной терапии');
  await page.getByTestId('room-type-room.ct').click();
  await page.getByTestId('build-place').waitFor({ timeout: 5000 });
  await page.waitForTimeout(500);
  // участок с крылом — 52 × 28, весь на экране; призрак кабинета КТ — посреди участка (21, 10): тянем в
  // крыло, к верхнему краю (41, 0)
  const wingCell = async (x: number, y: number) => {
    const box = (await page.getByTestId('build-map').boundingBox())!;
    const c = 16 * Math.min(box.width / (52 * 16), box.height / (28 * 16));
    return { x: box.x + (box.width - 52 * c) / 2 + (x + 0.5) * c, y: box.y + (box.height - 28 * c) / 2 + (y + 0.5) * c };
  };
  const from = await wingCell(25, 13);
  const to = await wingCell(45, 3);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 20 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(400);
  const wingCash = await text(page, 'build-cash');
  await page.getByTestId('build-place').click();
  await page.getByTestId('build-tool-room').waitFor({ timeout: 5000 });
  check((await text(page, 'build-cash')) !== wingCash && (await page.getByTestId('build-undo').innerText()).includes('(1)'),
    `глава 3: кабинет КТ — в крыле (${wingCash} → ${await text(page, 'build-cash')})`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '15-chapter3-build.png') });
  await page.getByTestId('build-done').click();

  // первая смена отделения (часть 45б, сценарий chapter3): глава 3 с начала — кабинет КТ работает; первая скорая —
  // инфаркт нижней стенки: сортировка, карта, ЭКГ у постели — подсказка заведующей «Инфаркт и минуты»; расспрос
  // перед тромболизисом, тромболизис со спутниками и перевод в сосудистый центр; потом пришедший сам — паралич
  // лица: после первого вопроса — подсказка «Лицо и лоб», глюкокортикоид — домой; потом скорая — инсульт (часть 46в):
  // осмотр — подсказка «Инсульт: счёт от начала», глюкоза, КТ — с заключением в 40 минут, тромболизис у постели и
  // «В ПИТ», на обходе — в палате интенсивной терапии. Заданные приходят не разом (часть 46в): каждый — не раньше
  // чем через 40 минут после прежнего
  // сначала уйти со стройки в меню: уходя, игра сохраняет карьеру 3 — после этого её и заменяем
  const c3 = chapter3StartSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/campaign-3.json', c3.save]);
  await page.goto(base);
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('career-3').waitFor({ timeout: 10_000 });
  await page.getByTestId('career-3').click();
  await page.getByTestId('career-continue').click();
  await page.getByTestId('sandbox-open').waitFor({ timeout: 10_000 });
  await page.getByTestId('sandbox-open').click();
  await page.getByTestId('clinic-map').waitFor({ timeout: 10_000 });
  await fastClock(page);
  const ambulanceIn = async () => (await page.locator('[data-testid^="ambulance-"]').count()) > 0;
  check(await runClockUntil(page, ambulanceIn), 'глава 3: первая скорая смены отделения — в первые минуты');
  await page.getByTestId('tab-pause').click();
  const stemiId = (await page.locator('[data-testid^="ambulance-"]').first().getAttribute('data-testid'))!.replace('ambulance-', '');
  await page.getByTestId(`ambulance-${stemiId}`).click();
  await page.getByTestId('handover-reason').waitFor({ timeout: 5000 });
  await page.getByTestId('sort-red').click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByTestId(`queue-${stemiId}`).waitFor({ timeout: 10_000 });
  await page.getByTestId(`queue-${stemiId}`).click();
  // карта открывается на «Спросить»: первым делом — ЭКГ у постели
  await visible(page, 'visit-decide').waitFor({ timeout: 30_000 });
  check(!(await page.getByTestId('tip-text').count()), 'глава 3: у инфаркта до первого дела подсказки нет');
  await order(page, 'exam.ecg');
  await page.getByTestId('tip-text').waitFor({ timeout: 10_000 });
  check((await text(page, 'tip-text')).startsWith('ЭКГ у постели — в первые 10') && (await text(page, 'tip-sheet')).includes('Е. В. Соколова'),
    `глава 3: у инфаркта после ЭКГ — подсказка заведующей (${(await text(page, 'tip-text')).slice(0, 60)})`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, '15-chapter3-tip.png') });
  await page.getByTestId('tip-sheet-close').click();
  await page.getByTestId('tip-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByTestId('tab-ask').click();
  await page.getByTestId('exam-exam.ask_lysis').click();
  await page.getByTestId('done-exam.ask_lysis').waitFor({ timeout: 10_000 });
  await visible(page, 'visit-decide').click();
  await page.getByTestId('dx-cond.acs').click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('tx-tx.thrombolysis').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.thrombolysis').isDisabled()), 'глава 3: тромболизис у постели в смотровой — можно');
  for (const tx of ['tx.thrombolysis', 'tx.aspirin_acs', 'tx.clopidogrel', 'tx.enoxaparin_acs']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-ambulance').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-outcome').waitFor({ timeout: 10_000 });
  const stemiOut = await text(page, 'visit-outcome');
  check((await text(page, 'visit-truth')).includes('Острый коронарный синдром')
    && /(Переведён|Переведена) в сосудистый центр\. Тромболизис (помог|не помог)|в сосудистом центре на \d-е\u00a0сутки/.test(stemiOut),
    `глава 3: инфаркт — тромболизис здесь и перевод («${stemiOut.replace(/\n/g, ' · ').slice(0, 160)}»)`);
  await page.getByTestId('shift-to-queue').click();
  // потом пришедший сам — паралич лица: не раньше чем через 40 минут после инфаркта
  await fastClock(page);
  check(await runClockUntil(page, async () => (await page.getByTestId(`queue-${c3.palsy}`).count()) > 0, 120_000), 'глава 3: паралич лица — в очереди после инфаркта');
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`queue-${c3.palsy}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 30_000 });
  await page.getByTestId('exam-exam.ask_stroke').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 10_000 });
  check((await text(page, 'tip-text')).startsWith('Перекошенное лицо — не всегда инсульт') && (await text(page, 'tip-sheet')).includes('Е. В. Соколова'),
    `глава 3: у паралича лица после первого вопроса — подсказка «Лицо и лоб» (${(await text(page, 'tip-text')).slice(0, 60)})`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, '15-chapter3-face-tip.png') });
  await page.getByTestId('tip-sheet-close').click();
  await page.getByTestId('tip-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.bell_palsy').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.steroid_systemic_short').waitFor({ timeout: 5000 });
  await page.getByTestId('tx-tx.steroid_systemic_short').click();
  await page.getByTestId('setting-home').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  check((await text(page, 'visit-truth')).includes('Невропатия лицевого нерва'), `глава 3: паралич лица — глюкокортикоид и домой (${await text(page, 'visit-truth')})`);
  await page.getByTestId('shift-to-queue').click();
  // потом скорая — инсульт в окне: не раньше чем через 40 минут после паралича лица
  await fastClock(page);
  check(await runClockUntil(page, async () => (await page.getByTestId(`ambulance-${c3.stroke}`).count()) > 0, 180_000), 'глава 3: инсульт по скорой — после паралича лица');
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`ambulance-${c3.stroke}`).click();
  await page.getByTestId('handover-reason').waitFor({ timeout: 5000 });
  await page.getByTestId('sort-red').click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByTestId(`queue-${c3.stroke}`).waitFor({ timeout: 10_000 });
  await page.getByTestId(`queue-${c3.stroke}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 30_000 });
  await examine(page, 'exam.neuro_exam');
  await page.getByTestId('tip-text').waitFor({ timeout: 10_000 });
  check((await text(page, 'tip-text')).startsWith('Внезапная слабость, перекошенное лицо') && (await text(page, 'tip-sheet')).includes('Е. В. Соколова'),
    `глава 3: у инсульта после осмотра — подсказка «Инсульт: счёт от начала» (${(await text(page, 'tip-text')).slice(0, 60)})`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, '15-chapter3-stroke-tip.png') });
  await page.getByTestId('tip-sheet-close').click();
  await page.getByTestId('tip-sheet').waitFor({ state: 'detached', timeout: 5000 });
  // сначала глюкоза, потом КТ — с заключением в 40 минут; пока КТ идёт — когда началось, противопоказания и тест
  // глотания
  await examine(page, 'exam.glucometer');
  await page.getByTestId('done-exam.glucometer').waitFor({ timeout: 10_000 });
  await order(page, 'exam.ct_head');
  await page.getByTestId('done-exam.ct_head').waitFor({ timeout: 10_000 });
  // повезли на КТ (0.5.12): расспрос — когда вернётся, заключение пишут без него
  const away = await visibleText(page, 'visit-away');
  await visible(page, 'tab-ask').click();
  check(away.startsWith('На обследовании: КТ') && (await visible(page, 'exam-exam.ask_stroke').isDisabled()), `глава 3: инсульт — повезли на КТ, вопросы — когда вернётся («${away}»)`);
  // привезённая скорая обрывает ожидание — ещё раз
  for (let i = 0; i < 8 && (await visible(page, 'exam-exam.ask_stroke').isDisabled()); i++) await visible(page, 'visit-wait').click();
  await visible(page, 'exam-exam.ask_stroke').click();
  await page.getByTestId('done-exam.ask_stroke').waitFor({ timeout: 10_000 });
  await visible(page, 'exam-exam.ask_lysis').click();
  await page.getByTestId('done-exam.ask_lysis').waitFor({ timeout: 10_000 });
  await examine(page, 'exam.swallow_test');
  await page.getByTestId('done-exam.swallow_test').waitFor({ timeout: 10_000 });
  const dysphagia = (await text(page, 'done-exam.swallow_test')).includes('не пройден');
  // ждать заключения КТ (привезённая скорая обрывает ожидание — ещё раз)
  for (let i = 0; i < 8 && (await page.getByTestId('visit-wait').count()) > 0; i++) await page.getByTestId('visit-wait').click();
  await tab(page, 'card');
  await visible(page, 'result-ct').waitFor({ timeout: 10_000 });
  check(await page.locator('text=Крови внутри черепа нет').first().isVisible().catch(() => false), 'глава 3: инсульт — КТ срезом в карте, крови внутри черепа нет');
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.stroke_ischemic').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.thrombolysis_stroke').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.thrombolysis_stroke').isDisabled()), 'глава 3: тромболизис при инсульте у постели в смотровой — можно');
  await page.getByTestId('tx-tx.thrombolysis_stroke').click();
  // тест глотания не пройден — зонд (814_1, раздел 3.1.1.6)
  if (dysphagia) await page.getByTestId('tx-tx.ng_tube').click();
  await page.getByTestId('setting-icu').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const strokeOut = await page.locator('body').innerText();
  check(strokeOut.includes('Ишемический инсульт') && strokeOut.includes('Лежит в палате интенсивной терапии') && !/Не назначено|не показано|Окно закрылось|позже срока/.test(strokeOut),
    `глава 3: инсульт — тромболизис и ПИТ («${strokeOut.replace(/\n/g, ' · ').slice(0, 240)}»)`);
  await page.screenshot({ path: join(OUT, '15-chapter3-stroke.png'), fullPage: true });
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('rounds-open').waitFor({ timeout: 10_000 });
  await page.getByTestId('rounds-open').click();
  await page.getByTestId(`round-icu-${c3.stroke}`).waitFor({ timeout: 10_000 });
  check((await text(page, `round-icu-${c3.stroke}`)) === 'Палата интенсивной терапии, под монитором', `глава 3: инсульт на обходе — ${await text(page, `round-icu-${c3.stroke}`)}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '15-chapter3-rounds.png'), fullPage: true });
  await page.goBack();

  // глава 4 (spec 2026-10-chapter-4, часть 61в, сценарий chapter4): карьера 3 с выполненной главой 3 и лежащим в палате —
  // «Перейти в городскую больницу» сразу: лежащих долечат врачи районной больницы (часть 61б); лист перехода — новая
  // больница, штат и касса; глава 4 — письма главврача, заведующей реанимацией и наставника, девять заданий; на стройке —
  // реанимация, боксы, эндоскопия и МРТ. Сначала — в меню: живая партия — та же карьера 3 (сценарий главы 3), и, уходя со
  // страницы, она записала бы себя поверх подменённого сохранения (так вышло в проверках 0.5.0: в части 61в сценарий главы 4
  // гоняли без сценария главы 3 перед ним)
  await page.goto(base);
  await page.getByTestId('menu-campaign').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/campaign-3.json', chapter3DoneSave()]);
  await page.goto(base);
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('career-3').waitFor({ timeout: 10_000 });
  check((await text(page, 'career-3')).includes('Глава 3. Сердце и мозг'), `глава 4: карьера 3 — ${(await text(page, 'career-3')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('career-3').click();
  await page.getByTestId('career-continue').click();
  await page.getByTestId('chapter-next').waitFor({ timeout: 10_000 });
  check((await text(page, 'chapter-next')).startsWith('Перейти в городскую больницу') && !(await page.getByTestId('chapter-next').isDisabled()),
    `глава 3 выполнена, лежащий в палате переход не держит: ${(await text(page, 'chapter-next')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('chapter-next').click();
  await page.getByTestId('chapter-next-text').waitFor({ timeout: 5000 });
  check((await text(page, 'chapter-next-text')).includes('Больница, штат и касса будут новыми') && (await text(page, 'chapter-next-text')).includes('Лежащих в ней — 1 — долечат её врачи.'),
    `глава 4: лист перехода — ${(await text(page, 'chapter-next-text')).replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '16-chapter4-move.png') });
  await page.getByTestId('chapter-next-yes').click();
  await page.getByTestId('chapter-next-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(500);
  check((await text(page, 'chapter')).startsWith('Глава 4. Большая больница') && (await text(page, 'chapter-day')).startsWith('городская больница в Верхнеборске · перед первой сменой')
    && (await page.locator('[data-testid^="mission-"]').count()) === 9 && (await page.getByTestId('chapter-next').count()) === 0,
    `глава 4: ${(await text(page, 'chapter-day'))}, заданий ${await page.locator('[data-testid^="mission-"]').count()}`);
  check((await text(page, 'mission-ricu')).includes('пока нет') && (await text(page, 'mission-sepsis')).includes('0 из 3'), 'глава 4: ход заданий — реанимация, серия сепсиса');
  await page.getByTestId('letter-hello').click();
  await page.getByTestId('letter-text').waitFor({ timeout: 5000 });
  check((await text(page, 'letter-text')).startsWith('Коллега, добро пожаловать в Верхнеборск') && (await text(page, 'letter-sheet')).includes('Б. А. Ветров'),
    'глава 4: письмо главного врача городской больницы');
  await page.screenshot({ path: join(OUT, '16-chapter4-letter.png') });
  await page.getByTestId('letter-sheet-close').click();
  await page.getByTestId('letter-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '16-chapter4.png'), fullPage: true });
  await page.getByTestId('sandbox-build').click();
  await page.getByTestId('build-map').waitFor({ timeout: 10_000 });
  await page.getByTestId('build-tool-room').click();
  for (const type of ['room.ricu', 'room.box', 'room.endoscopy', 'room.mri']) check(await page.getByTestId(`room-type-${type}`).isVisible(), `глава 4: на стройке — ${type}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '16-chapter4-build.png') });
  await page.getByTestId('room-picker-close').click();
  await page.getByTestId('build-done').click();

  // первая смена с заведующей реанимацией (часть 60б): больница — вся, эндоскопия и боксы работают. Скорая — септический
  // шок: сортировка, неврологический осмотр — подсказка «Сепсис: час на антибиотик», кровь на посев, антибиотик, раствор, норэпинефрин —
  // в ПИТ (при шоке без дыхательной недостаточности ИВЛ не нужна: «В ОРИТ» был бы больше нужного); потом пришедший сам —
  // рвота кровью: расспрос — подсказка «Кровь после рвоты», ЭГДС в первые 2 часа, гемостаз через эндоскоп — в палату; потом
  // пришедшая сама — понос и обезвоживание: расспрос — подсказка «Понос и бокс», растворы в вену — в бокс. Обход — ПИТ под
  // монитором
  const c4 = chapter4StartSave();
  await page.goto(base);
  await page.getByTestId('menu-quick').waitFor({ timeout: 10_000 });
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/campaign-3.json', c4.save]);
  await page.goto(base);
  await page.getByTestId('menu-campaign').click();
  await page.getByTestId('career-3').waitFor({ timeout: 10_000 });
  await page.getByTestId('career-3').click();
  await page.getByTestId('career-continue').click();
  await page.getByTestId('sandbox-open').waitFor({ timeout: 10_000 });
  await page.getByTestId('sandbox-open').click();
  await page.getByTestId('clinic-map').waitFor({ timeout: 10_000 });
  await fastClock(page);
  check(await runClockUntil(page, async () => (await page.getByTestId(`ambulance-${c4.sepsis}`).count()) > 0), 'глава 4: первая скорая — септический шок');
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`ambulance-${c4.sepsis}`).click();
  await page.getByTestId('handover-reason').waitFor({ timeout: 5000 });
  await page.getByTestId('sort-red').click();
  await page.getByTestId('handover-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await page.getByTestId(`queue-${c4.sepsis}`).waitFor({ timeout: 10_000 });
  await page.getByTestId(`queue-${c4.sepsis}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 30_000 });
  // давление, пульс и дыхание — с листа передачи; для qSOFA осталось сознание — осмотр со шкалой комы Глазго
  await examine(page, 'exam.neuro_exam');
  await page.getByTestId('tip-text').waitFor({ timeout: 10_000 });
  check((await text(page, 'tip-text')).startsWith('Давление 100 и ниже, дыхание 22 в минуту и чаще') && (await text(page, 'tip-sheet')).includes('И. О. Крылова'),
    `глава 4: у сепсиса после неврологического осмотра — подсказка заведующей реанимацией (${(await text(page, 'tip-text')).slice(0, 60)})`);
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, '16-chapter4-tip.png') });
  await page.getByTestId('tip-sheet-close').click();
  await page.getByTestId('tip-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.sepsis').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.antibiotic_iv').waitFor({ timeout: 5000 });
  for (const tx of ['tx.blood_culture', 'tx.antibiotic_iv', 'tx.balanced_fluids', 'tx.norepinephrine']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-icu').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const sepsisOut = await page.locator('body').innerText();
  check(sepsisOut.includes('Сепсис') && sepsisOut.includes('Лежит в палате интенсивной терапии') && !/Не назначено|не показано|позже срока/.test(sepsisOut),
    `глава 4: септический шок — посевы, антибиотик в срок, норэпинефрин и ПИТ («${sepsisOut.replace(/\n/g, ' · ').slice(0, 240)}»)`);
  await page.screenshot({ path: join(OUT, '16-chapter4-sepsis.png'), fullPage: true });
  await page.getByTestId('shift-to-queue').click();
  // потом пришедший сам — рвота кровью: не раньше чем через 40 минут после скорой
  await fastClock(page);
  check(await runClockUntil(page, async () => (await page.getByTestId(`queue-${c4.tear}`).count()) > 0, 120_000), 'глава 4: рвота кровью — в очереди после скорой');
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`queue-${c4.tear}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 30_000 });
  await visible(page, 'tab-ask').click();
  await visible(page, 'exam-exam.ask_abdomen').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 10_000 });
  check((await text(page, 'tip-text')).startsWith('Рвота кровью после многократной рвоты') && (await text(page, 'tip-sheet')).includes('И. О. Крылова'),
    `глава 4: у рвоты кровью после первого вопроса — подсказка «Кровь после рвоты» (${(await text(page, 'tip-text')).slice(0, 60)})`);
  await page.getByTestId('tip-sheet-close').click();
  await page.getByTestId('tip-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await order(page, 'exam.egd');
  await page.getByTestId('done-exam.egd').waitFor({ timeout: 10_000 });
  for (let i = 0; i < 8 && (await page.getByTestId('visit-wait').count()) > 0; i++) await page.getByTestId('visit-wait').click();
  // снимок эндоскопа — тут же, в строке назначения (0.6.0)
  await visible(page, 'result-egd').waitFor({ timeout: 10_000 });
  await visible(page, 'done-exam.egd').first().evaluate(el => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(OUT, '16-chapter4-egd.png') });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.mallory_weiss').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.endoscopic_hemostasis').waitFor({ timeout: 5000 });
  check(!(await page.getByTestId('tx-tx.endoscopic_hemostasis').isDisabled()), 'глава 4: гемостаз через эндоскоп — можно');
  for (const tx of ['tx.endoscopic_hemostasis', 'tx.ppi_iv']) await page.getByTestId(`tx-${tx}`).click();
  await page.getByTestId('setting-admit').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const tearOut = await page.locator('body').innerText();
  check(tearOut.includes('Мэллори') && tearOut.includes('Лежит в палате') && !/Не назначено|не показано|позже срока/.test(tearOut),
    `глава 4: разрыв Мэллори–Вейсса — ЭГДС в срок, гемостаз и палата («${tearOut.replace(/\n/g, ' · ').slice(0, 240)}»)`);
  await page.getByTestId('shift-to-queue').click();
  // потом пришедшая сама — понос и обезвоживание III степени: в бокс
  await fastClock(page);
  check(await runClockUntil(page, async () => (await page.getByTestId(`queue-${c4.dry}`).count()) > 0, 180_000), 'глава 4: обезвоживание — в очереди после рвоты кровью');
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`queue-${c4.dry}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 30_000 });
  await visible(page, 'tab-ask').click();
  await visible(page, 'exam-exam.ask_abdomen').click();
  await page.getByTestId('tip-text').waitFor({ timeout: 10_000 });
  check((await text(page, 'tip-text')).startsWith('Понос и рвота с жаждой') && (await text(page, 'tip-sheet')).includes('И. О. Крылова'),
    `глава 4: у обезвоживания после первого вопроса — подсказка «Понос и бокс» (${(await text(page, 'tip-text')).slice(0, 60)})`);
  await page.getByTestId('tip-sheet-close').click();
  await page.getByTestId('tip-sheet').waitFor({ state: 'detached', timeout: 5000 });
  await visible(page, 'visit-decide').click();
  await visible(page, 'dx-cond.gastroenteritis').click();
  await visible(page, 'decision-to-plan').click();
  await page.getByTestId('tx-tx.balanced_fluids').waitFor({ timeout: 5000 });
  await page.getByTestId('tx-tx.balanced_fluids').click();
  await page.getByTestId('setting-box').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  const dryOut = await page.locator('body').innerText();
  check(dryOut.includes('Острый гастроэнтерит') && dryOut.includes('Лежит в боксе инфекционного отделения') && !/Не назначено|не показано/.test(dryOut),
    `глава 4: обезвоживание — растворы в вену и бокс («${dryOut.replace(/\n/g, ' · ').slice(0, 240)}»)`);
  await page.screenshot({ path: join(OUT, '16-chapter4-box.png'), fullPage: true });
  await page.getByTestId('shift-to-queue').click();
  await page.getByTestId('rounds-open').waitFor({ timeout: 10_000 });
  await page.getByTestId('rounds-open').click();
  await page.getByTestId(`round-icu-${c4.sepsis}`).waitFor({ timeout: 10_000 });
  check((await text(page, `round-icu-${c4.sepsis}`)) === 'Палата интенсивной терапии, под монитором', `глава 4: септический шок на обходе — ${await text(page, `round-icu-${c4.sepsis}`)}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '16-chapter4-rounds.png'), fullPage: true });
  await page.goBack();

  // «Случай дня»: последние 30 дней, приём, разбор, отметка в списке (spec 2026-09-campaign, часть 14)
  await page.goto(base);
  await page.getByTestId('menu-daily').click();
  await page.getByTestId('daily-base').waitFor({ timeout: 10_000 });
  const days = page.locator('[data-testid^="daily-20"]');
  const today = days.first();
  check((await days.count()) === 30 && (await today.innerText()).startsWith('Сегодня'), `случай дня: последние ${await days.count()} дней, сегодня первым`);
  await today.click();
  await page.getByTestId('exam-exam.ask_complaints').waitFor({ timeout: 10_000 });
  await page.getByTestId('exam-exam.ask_complaints').click();
  // «Назад» посреди приёма (замечание владельца 17.10.2026): в списке — «начат», снова в день — тот же приём
  const dailyClock = await text(page, 'visit-clock');
  await page.goBack();
  await page.getByTestId('daily-base').waitFor({ timeout: 10_000 });
  const begun = (await today.innerText()).replace(/\n/g, ' · ');
  // в главном меню — тоже «начат» (0.6.5); оттуда — снова в список и в день
  await page.goto(base);
  await page.getByTestId('menu-daily').waitFor({ timeout: 10_000 });
  const menuBegun = (await text(page, 'menu-daily')).replace(/\n/g, ' · ');
  await page.getByTestId('menu-daily').click();
  await page.getByTestId('daily-base').waitFor({ timeout: 10_000 });
  await today.click();
  // приём открывается на «Карте»: часы и время приёма — те же, что до «Назад»
  await page.getByTestId('visit-clock').waitFor({ timeout: 10_000 });
  check(begun.includes('начат') && menuBegun.includes('сегодня начат') && (await text(page, 'visit-clock')) === dailyClock,
    `случай дня: «Назад» и снова в день — с того же места («${begun}», в меню — «${menuBegun}», ${dailyClock})`);
  await page.getByTestId('visit-decide').click();
  await page.locator('[data-testid^="hint-"]').first().click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-home').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  check((await text(page, 'visit-truth')).startsWith('На самом деле:'), `случай дня: разбор — ${await text(page, 'visit-truth')}`);
  // случай дня — загадка по мере трудности (часть 92, spec 2026-10-case-difficulty): разбор называет его трудным
  check((await text(page, 'visit-hardness')).startsWith('Случай трудный: по жалобам похоже на '), `случай дня: трудность — ${await text(page, 'visit-hardness')}`);
  await page.getByTestId('daily-to-list').click();
  await page.getByTestId('daily-base').waitFor({ timeout: 10_000 });
  check((await today.innerText()).includes('Сыгран: '), `случай дня: в списке — ${(await today.innerText()).replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '17-daily.png') });
  await page.goto(base);
  await page.getByTestId('menu-daily').waitFor({ timeout: 10_000 });
  check((await text(page, 'menu-daily')).includes('сегодня сыгран: '), `случай дня: в главном меню — ${(await text(page, 'menu-daily')).replace(/\n/g, ' · ')}`);
  // и в «Быстрой игре» (1.1.7, просьба владельца 01.11.2026) — с той же подсказкой; касание — к списку дней
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('quick-daily').waitFor({ timeout: 10_000 });
  const quickDaily = (await text(page, 'quick-daily')).replace(/\n/g, ' · ');
  await page.getByTestId('quick-daily').click();
  await page.getByTestId('daily-base').waitFor({ timeout: 10_000 });
  check(quickDaily.startsWith('Случай дня') && quickDaily.includes('сегодня сыгран: '), `случай дня: в «Быстрой игре» — ${quickDaily}`);

  // «Разобрать случай» (spec 2026-10-study-case, часть 74): из статьи инсульта — больной в больнице с сосудистым
  // отделением, привезённый скорой; разбор, «К статье»; в практику приём не идёт
  await page.goto(`${base}/encyclopedia/article/cond.stroke_ischemic`);
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  const seenBefore = await visibleText(page, 'enc-practice');
  await page.waitForFunction(() => [...document.querySelectorAll('[data-testid="enc-study-where"]')].some(e => e.textContent?.includes('отделением')), undefined, { timeout: 10_000 }).catch(() => undefined);
  check((await visibleText(page, 'enc-study-where')).includes('в районной больнице с сосудистым отделением'), `разобрать случай: где — ${await visibleText(page, 'enc-study-where')}`);
  await visible(page, 'enc-study').click();
  await page.getByTestId('visit-decide').waitFor({ timeout: 10_000 });
  check((await page.locator('body').innerText()).includes('Привезла скорая: давление, пульс и сатурацию померил фельдшер'), 'разобрать случай: привезла скорая — давление уже померил фельдшер');
  await page.getByTestId('visit-decide').click();
  await page.getByTestId('dx-cond.stroke_ischemic').click();
  await page.getByTestId('decision-to-plan').click();
  await page.getByTestId('setting-icu').click();
  await page.getByTestId('visit-finish').click();
  await page.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  check((await text(page, 'visit-truth')).includes('Ишемический инсульт'), `разобрать случай: разбор — ${await text(page, 'visit-truth')}`);
  check(await page.getByTestId('study-again').isVisible(), 'разобрать случай: под разбором — «Ещё один такой больной»');
  await page.getByTestId('study-to-article').click();
  await visible(page, 'enc-article-title').waitFor({ timeout: 10_000 });
  check((await visibleText(page, 'enc-article-title')) === 'Ишемический инсульт' && (await visibleText(page, 'enc-practice')) === seenBefore,
    `разобрать случай: к статье, в практику не идёт — ${seenBefore} → ${await visibleText(page, 'enc-practice')}`);

  // «Смена»: больница главы открыта (карьера есть), своя — есть песочница; смена в посёлке из
  // сохранения в конце дня — «Продолжить», закрыть день, итог по категориям, лучший результат
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-single').click();
  await page.getByTestId('venue-preset.clinic').waitFor({ timeout: 10_000 });
  // районная больница — с тех пор как карьера 2 перешла в главу 2
  // с частью 45а — и районная больница с сосудистым отделением: карьера 3 перешла в главу 3; с частью 60а — и городская
  // больница, с частью 61в — открытая: карьера 3 перешла и в главу 4 (сценарий chapter4)
  check(!(await page.getByTestId('venue-preset.village').isDisabled()) && !(await page.getByTestId('venue-preset.district').isDisabled())
    && !(await page.getByTestId('venue-preset.vascular').isDisabled()) && !(await page.getByTestId('venue-preset.city').isDisabled())
    && (await page.locator('[data-testid^="venue-"]').count()) === 6,
    `смена: больницы — практика, посёлок, районная, с сосудистым отделением, городская, своя (${(await text(page, 'venue-sandbox')).replace(/\n/g, ' · ')})`);
  // кто принимает (вопрос 16, часть 79): выбор — там, где работают нанятые врачи, — в городской больнице; «Только вы» —
  // смена «принимаете один»
  const whoAtClinic = await page.getByTestId('who-solo').count();
  await page.getByTestId('venue-preset.city').click();
  await page.getByTestId('who-solo').click();
  check(whoAtClinic === 0 && (await page.getByTestId('who-solo').count()) === 1, 'смена: «Кто принимает» — в городской больнице, в амбулатории практики — нет');
  await page.screenshot({ path: join(OUT, '18-single-solo.png'), fullPage: true });
  await page.getByTestId('single-start').click();
  await page.getByTestId('shift-clock').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(500); // запись смены — следующим тиком
  await page.screenshot({ path: join(OUT, '18-single-solo-map.png') });
  await page.goto(base);
  await page.getByTestId('menu-continue').waitFor({ timeout: 10_000 });
  check((await text(page, 'menu-continue')).includes('смена: Городская больница, принимаете один'),
    `смена, где принимаете только вы: «Продолжить» — ${(await text(page, 'menu-continue')).replace(/\n/g, ' · ')}`);
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/single.json', singleEndOfDaySave()]);
  await page.goto(base);
  await page.getByTestId('menu-continue').waitFor({ timeout: 10_000 });
  check((await text(page, 'menu-continue')).includes('смена: Амбулатория в посёлке'), `меню: «Продолжить» — ${(await text(page, 'menu-continue')).replace(/\n/g, ' · ')}`);
  await page.getByTestId('menu-continue').click();
  await page.getByTestId('shift-close-day').waitFor({ timeout: 15_000 });
  await page.getByTestId('shift-close-day').click();
  await page.getByTestId('single-result').waitFor({ timeout: 10_000 });
  check((await page.getByTestId('single-accuracy').count()) === 1 && (await page.getByTestId('single-speed').count()) === 1 && /^[ABCD]$/.test(await text(page, 'single-overall'))
    && (await text(page, 'single-best')) === 'Лучший результат в этой больнице.', `смена: итог — ${(await text(page, 'single-result')).replace(/\n/g, ' · ')}`);
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(OUT, '18-single.png'), fullPage: true });
  check(await page.getByTestId('single-again').isVisible() && (await page.getByTestId('shift-next-day').count()) === 0, 'смена: в итогах — «Новая смена», следующего дня нет');

  // «Испытания» (часть 91, spec 2026-10-challenges, вопрос 50): «Быстрая игра» → «Испытания» — без выбранного «Начать
  // смену» нельзя; с «Нелюдимым врачом» и «Скупым главврачом» — смена, в «Продолжить» — их имена
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-challenges').click();
  await page.getByTestId('challenge-start').waitFor({ timeout: 10_000 });
  const noneOff = await page.getByTestId('challenge-start').isDisabled();
  await page.getByTestId('challenge-mute').click();
  await page.getByTestId('challenge-thrifty').click();
  check(noneOff && (await page.getByTestId('challenge-mute').getAttribute('aria-checked')) === 'true' && (await page.getByTestId('challenge-thrifty').getAttribute('aria-checked')) === 'true'
    && (await page.getByTestId('challenge-rural').getAttribute('aria-checked')) === 'false' && !(await page.getByTestId('challenge-start').isDisabled()),
    'испытания: без выбранного «Начать смену» нельзя; отмечены «Нелюдимый врач» и «Скупой главврач»');
  await page.screenshot({ path: join(OUT, '18-challenges.png'), fullPage: true });
  await page.getByTestId('challenge-start').click();
  await page.getByTestId('shift-clock').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(500); // запись смены — следующим тиком
  await page.goto(base);
  await page.getByTestId('menu-continue').waitFor({ timeout: 10_000 });
  check((await text(page, 'menu-continue')).includes('Нелюдимый врач, Скупой главврач'), `испытания: «Продолжить» — ${(await text(page, 'menu-continue')).replace(/\n/g, ' · ')}`);
  // приём при них: карта — на «Осмотреть»; на «Спросить» — пояснение, вопросы серые; аллергии и прочее — «Из карты»;
  // в шапке — сколько потрачено из 1 500 ₽
  const ch = challengeSave();
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/single.json', ch.save]);
  await page.goto(base);
  await page.getByTestId('menu-continue').click();
  await page.getByTestId(`queue-${ch.id}`).waitFor({ timeout: 15_000 });
  await page.getByTestId('tab-pause').click();
  await page.getByTestId(`queue-${ch.id}`).click();
  await visible(page, 'visit-decide').waitFor({ timeout: 15_000 });
  const firstTab = await visible(page, 'tab-examine').first().getAttribute('aria-selected');
  const spent = await visibleText(page, 'visit-clock');
  const fromCard = [...new Set((await cardText(page)).match(/Из карты: [^\n]+/g) ?? [])];
  await tab(page, 'ask');
  const askOff = await visible(page, 'exam-exam.ask_complaints').first().isDisabled();
  check(firstTab === 'true' && /из 1\s500\s₽/.test(spent) && fromCard.length === 3 && askOff && (await visible(page, 'challenge-ask-note').count()) === 1,
    `испытания: карта на «Осмотреть» — ${firstTab}, ${spent}, ${fromCard.join(' · ')}, вопросы серые — ${askOff}`);
  await page.screenshot({ path: join(OUT, '18-challenge-ask.png') });

  // сценарии (часть 91, spec 2026-10-scenarios, вопрос 55): в «Испытаниях и сценариях» — три сценария; «Закрыли соседнюю
  // больницу» в амбулатории не провести — нет смотровой приёмного; «Зимний грипп» — цель и «Начать неделю», в «Продолжить»
  // — день недели
  await page.goto(base);
  await page.getByTestId('menu-quick').click();
  await page.getByTestId('menu-challenges').click();
  await page.getByTestId('scenario-neighbor').waitFor({ timeout: 10_000 });
  const scenarioCount = await page.locator('[data-testid^="scenario-"]').count();
  await page.getByTestId('scenario-neighbor').click();
  await page.getByTestId('scenario-start').waitFor({ timeout: 10_000 });
  // под экраном сценария — экран испытаний со своими кнопками больниц: берём видимые
  await visible(page, 'venue-preset.clinic').first().waitFor({ timeout: 10_000 });
  const noEr = await visible(page, 'venue-preset.clinic').first().isDisabled();
  const noErHint = await visibleText(page, 'venue-preset.clinic');
  await page.goBack();
  await page.getByTestId('scenario-flu').click();
  await page.getByTestId('scenario-goal').waitFor({ timeout: 10_000 });
  await visible(page, 'venue-preset.clinic').first().waitFor({ timeout: 10_000 });
  const fluGoal = await visibleText(page, 'scenario-goal');
  check(scenarioCount === 3 && noEr && noErHint.includes('нет смотровой приёмного') && fluGoal.startsWith('Цель: распознать пневмонию')
    && !(await page.getByTestId('scenario-start').isDisabled()), `сценарии: три; без скорой — ${noErHint.replace(/\n/g, ' · ')}; «Зимний грипп» — ${fluGoal}`);
  await page.screenshot({ path: join(OUT, '18-scenario.png'), fullPage: true });
  await page.getByTestId('scenario-start').click();
  await page.getByTestId('shift-clock').waitFor({ timeout: 15_000 });
  await page.waitForTimeout(500); // запись — следующим тиком
  await page.goto(base);
  await page.getByTestId('menu-continue').waitFor({ timeout: 10_000 });
  check((await text(page, 'menu-continue')).includes('сценарий «Зимний грипп», день 1 из 5'), `сценарии: «Продолжить» — ${(await text(page, 'menu-continue')).replace(/\n/g, ' · ')}`);
  // конец первой смены недели: итог дня — день недели и цели, «Следующая смена» — вторая с 08:00
  await page.evaluate(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/scenario.json', scenarioEndOfDaySave()]);
  await page.goto(base);
  await page.getByTestId('menu-continue').click();
  await page.getByTestId('shift-close-day').waitFor({ timeout: 15_000 });
  await page.getByTestId('shift-close-day').click();
  await page.getByTestId('scenario-result').waitFor({ timeout: 10_000 });
  const weekDay = await text(page, 'scenario-day');
  const goals = await page.locator('[data-testid^="scenario-goal-"]').count();
  const nextShift = await text(page, 'shift-next-day');
  check(weekDay === 'Неделя: день 1 из 5' && goals === 3 && nextShift === 'Следующая смена' && (await page.getByTestId('single-result').count()) === 1
    && (await page.getByTestId('scenario-verdict').count()) === 0, `сценарии: итог дня — ${weekDay}, целей ${goals}, «${nextShift}»`);
  await page.screenshot({ path: join(OUT, '18-scenario-day.png'), fullPage: true });
  await page.getByTestId('shift-next-day').click();
  await page.getByTestId('shift-clock').waitFor({ timeout: 10_000 });
  check((await text(page, 'shift-clock')) === '08:00', `сценарии: вторая смена недели — с ${await text(page, 'shift-clock')}`);

  // конец дня из сохранения: закрыть день, итоги, разбор случая из итогов, следующий день
  const day = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  await day.addInitScript(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/shift.json', endOfDaySave()]);
  const p2 = await day.newPage();
  p2.on('pageerror', e => errors.push(String(e)));
  await p2.goto(`${base}/shift`);
  await p2.getByTestId('shift-close-day').waitFor({ timeout: 15_000 });
  const late = await text(p2, 'shift-clock');
  check(late >= '15:00', `сохранение смены читается: день 1, ${late}, все приняты — «Закрыть день»`);
  await p2.getByTestId('shift-close-day').click();
  await p2.getByTestId('summary-seen').waitFor({ timeout: 10_000 });
  const seen = await text(p2, 'summary-seen');
  check(/^Принято\n\d+ из \d+$/.test(seen), `итоги дня: ${seen.replace('\n', ' ')}`);
  await p2.screenshot({ path: join(OUT, '09-shift-summary.png'), fullPage: true });
  await p2.locator('[data-testid^="case-"]').first().click();
  await p2.getByTestId('visit-truth').waitFor({ timeout: 10_000 });
  check((await text(p2, 'visit-truth')).startsWith('На самом деле:'), 'итоги дня: разбор каждого приёма');
  await p2.getByTestId('shift-to-summary').click();
  await p2.getByTestId('shift-next-day').click();
  await p2.getByTestId('shift-clock').waitFor({ timeout: 10_000 });
  check((await text(p2, 'shift-clock')) === '08:00', 'следующий день — с 08:00');
  await day.close();

  // перенос на другой телефон: «Сохранить в файл» — файл со всем прогрессом; на «другом
  // телефоне» (чистое хранилище) «Открыть файл» — что в файле, «Заменить» — и в меню сразу
  // свой врач: оговорка и имя пришли из файла (FR-SYS-7)
  await page.goto(base);
  await page.getByTestId('menu-settings').click();
  await page.getByTestId('settings-transfer').click();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('transfer-save').click()]);
  const transferFile = join(OUT, 'transfer.json');
  await download.saveAs(transferFile);
  await page.getByTestId('transfer-note').waitFor({ timeout: 5000 });
  check(/^Сохранено: anamnez-\d{4}-\d{2}-\d{2}\.json\.$/.test(await text(page, 'transfer-note')) && download.suggestedFilename().startsWith('anamnez-'),
    `перенос: ${await text(page, 'transfer-note')}`);
  const phone2 = await browser.newContext({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2 });
  const p4 = await phone2.newPage();
  p4.on('pageerror', e => errors.push(String(e)));
  await p4.goto(`${base}/transfer`);
  const [chooser] = await Promise.all([p4.waitForEvent('filechooser'), p4.getByTestId('transfer-open').click()]);
  await chooser.setFiles(transferFile);
  await p4.getByTestId('transfer-sheet').waitFor({ timeout: 5000 });
  check((await text(p4, 'transfer-line-0')).startsWith('Врач: Анна Петрова · приёмов: '), `перенос: в файле — ${(await text(p4, 'transfer-sheet')).replace(/\n/g, ' · ')}`);
  await p4.waitForTimeout(700); // лист выезжает снизу
  await p4.screenshot({ path: join(OUT, '20-transfer.png') });
  await p4.getByTestId('transfer-replace').click();
  await p4.getByTestId('transfer-note').waitFor({ timeout: 5000 });
  check((await text(p4, 'transfer-note')) === 'Готово: прогресс из файла на месте.', `перенос: ${await text(p4, 'transfer-note')}`);
  await p4.goto(base);
  await p4.getByTestId('menu-badge').waitFor({ timeout: 10_000 });
  check(((await p4.getByTestId('menu-badge').getAttribute('aria-label')) ?? '').includes('Анна Петрова') && (await p4.getByTestId('menu-continue').count()) === 1,
    'перенос: на другом телефоне — сразу меню, свой врач и «Продолжить»');
  await phone2.close();

  // маленький экран 360 × 640: длинный лист — выбор помещения — прокручивается, а не уходит
  // верхом за край; «Отмена» — на экране, последний тип выбирается прокруткой листа
  const small = await browser.newContext({ viewport: { width: 360, height: 640 }, deviceScaleFactor: 2 });
  await small.addInitScript(([key, value]) => localStorage.setItem(key, value), ['anamnez:saves/sandbox.json', sandboxFreshSave()]);
  const p3 = await small.newPage();
  p3.on('pageerror', e => errors.push(String(e)));
  await p3.goto(`${base}/quick`);
  await p3.getByTestId('menu-sandbox').click();
  await p3.getByTestId('restart-continue').click();
  await p3.getByTestId('sandbox-build').click();
  await p3.getByTestId('build-map').waitFor({ timeout: 10_000 });
  await p3.getByTestId('build-tool-room').click();
  await p3.getByTestId('room-type-room.ecg').waitFor({ timeout: 5000 });
  await p3.waitForTimeout(700); // лист выезжает снизу
  const firstType = (await p3.getByTestId('room-type-room.ecg').boundingBox())!;
  const cancel = (await p3.getByTestId('room-picker-close').boundingBox())!;
  check(firstType.y >= 0 && cancel.y + cancel.height <= 640,
    `маленький экран: выбор помещения — первый тип (верх ${Math.round(firstType.y)}) и «Отмена» (низ ${Math.round(cancel.y + cancel.height)} из 640) на экране`);
  await p3.screenshot({ path: join(OUT, '19-small-picker.png') });
  await p3.getByTestId('room-type-room.xray').click();
  await p3.getByTestId('build-place').waitFor({ timeout: 5000 });
  check(await p3.getByTestId('build-place').isVisible(), 'маленький экран: последний тип в листе выбирается прокруткой — призрак рентген-кабинета');
  // крупный текст (NFR-ACC-1, 0.6.3): на 360 × 640 с текстом 1,3 всё помещается — карта пациента смены на всех вкладках
  // и с открытым местом на фигуре (панель места сдвигала вкладки за нижний край), решение в два шага, профиль с итогами
  await p3.evaluate(([settings, profile, shift]) => {
    localStorage.setItem('anamnez:saves/settings.json', settings);
    localStorage.setItem('anamnez:saves/profile.json', profile);
    localStorage.setItem('anamnez:saves/shift.json', shift);
  }, [
    JSON.stringify({ schemaVersion: 1, savedAt: 'e2e', data: { textScale: 1.3, disclaimerAccepted: true, sound: 0, music: 0 } }),
    JSON.stringify({ schemaVersion: 1, savedAt: 'e2e', data: {
      doctor: { first: 'Анна', last: 'Петрова', sex: 'f' },
      stats: { cases: 40, correct: 28, partly: 7, wrong: 5, grades: { A: 15, B: 14, C: 8, D: 3 }, money: 360_000, minutes: 440, timed: 40,
        antibiotics: { given: 12, indicated: 10 }, danger: { met: 5, caught: 4 } },
      seen: { 'cond.arvi': 3 }, experience: { 'dept.therapy': 14 },
    } }),
    envelope(pneumoniaCase(buildDb().db)),
  ]);
  const wide: string[] = [];
  const look = async (where: string) => {
    await p3.waitForTimeout(400);
    wide.push(...(await overflowing(p3)).map(x => `${where}: ${x}`));
  };
  await p3.goto(`${base}/shift`);
  await p3.getByTestId('shift-continue').click();
  await p3.getByTestId('tab-card').waitFor({ timeout: 30_000 });
  for (const key of ['ask', 'examine', 'order', 'card'] as const) {
    await tab(p3, key);
    await look(key);
  }
  await part(p3, 'board');
  await look('гипотезы');
  await part(p3, 'results');
  await openPlace(p3, 'exam.lung_auscultation');
  await look('грудь на фигуре');
  await p3.getByTestId('visit-decide').click();
  await p3.getByTestId('dx-cond.pneumonia_cap').waitFor({ timeout: 5000 });
  await look('решение');
  await p3.getByTestId('dx-cond.pneumonia_cap').click();
  await p3.getByTestId('decision-to-plan').click();
  await p3.getByTestId('tx-tx.amoxicillin').waitFor({ timeout: 5000 });
  await look('лист назначений');
  await p3.goto(`${base}/profile`);
  await p3.getByTestId('kpi-cases').waitFor({ timeout: 10_000 });
  await look('профиль');
  // главное меню с бейджем врача (0.6.5): длиннее экрана — листается, но в ширину помещается
  await p3.goto(base);
  await p3.getByTestId('menu-badge').waitFor({ timeout: 10_000 });
  for (const x of await overflowing(p3)) if (!x.startsWith('страница выше окна')) wide.push(`меню: ${x}`);
  check(wide.length === 0, `крупный текст на маленьком экране: карта, гипотезы, решение, профиль, меню — ничего за краем${wide.length ? ` (${wide.slice(0, 4).join('; ')})` : ''}`);
  await p3.screenshot({ path: join(OUT, '19-small-large-text.png') });
  await small.close();

  const real = errors.filter(e => !/favicon/.test(e));
  check(real.length === 0, `нет ошибок в консоли${real.length ? `: ${real.slice(0, 3).join(' | ')}` : ''}`);
} catch (e) {
  failures.push(String(e));
  console.error(e);
  await page.screenshot({ path: join(OUT, 'failure.png') }).catch(() => undefined);
} finally {
  await browser.close();
  server.stop(true);
}
console.log(failures.length ? `\nНе прошло: ${failures.length}` : '\nВсё прошло');
process.exit(failures.length ? 1 : 0);
