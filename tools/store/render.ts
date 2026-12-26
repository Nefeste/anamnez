// npm run store — иконка, графика и снимки экрана для магазина и сайта (store/README.md,
// 12-publishing.md §8). Сначала `npm run export:web`: снимки — с настоящей игры в
// веб-сборке (стенд, ADR 0003) размером телефона 360 × 640 при плотности 3 — 1080 × 1920,
// шрифтами игры. Цветовая схема меняется штатной настройкой браузера, фон и подписи
// находятся снаружи снимка. Для смен и стройки сохранения создаёт tools/store/states.ts.
//
// Флаги: --only icons|graphics|shots (по умолчанию — всё).
import { mkdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { type Browser, chromium, type Page } from 'playwright';
import { buildDb } from '../content/load';
import { BRAND, iconSvg, markSvg } from './art';
import { CAPTIONS, type Frame } from './captions';
import { briefing, daily, openMenu } from './player';
import { acsCase, cityState, districtState, envelope, sandboxState } from './states';

const ROOT = join(import.meta.dir, '../..');
const DIST = join(ROOT, 'dist-web');
const FONTS = join(ROOT, 'node_modules/@fontsource/roboto');
const STORE = join(ROOT, 'store');
const ASSETS = join(ROOT, 'assets');
const only = (() => {
  const i = process.argv.indexOf('--only');
  return i >= 0 ? process.argv[i + 1] : undefined;
})();
const want = (part: 'icons' | 'graphics' | 'shots') => !only || only === part;


const TYPES: Record<string, string> = {
  '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json', '.png': 'image/png',
  '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ttf': 'font/ttf', '.woff2': 'font/woff2',
};

/** Вне страницы игры нет базового URL. Встраиваем обе части гарнитуры из того же
 * пакета, чтобы Chromium не подставил системный шрифт вместо заблокированного file://. */
function fontCss(): string {
  const faces: string[] = [];
  for (const weight of [400, 700, 800]) {
    for (const subset of ['latin', 'cyrillic']) {
      const bytes = readFileSync(join(FONTS, 'files', `roboto-${subset}-${weight}-normal.woff2`));
      const range = subset === 'latin' ? 'U+0000-03FF, U+2000-206F' : 'U+0400-052F';
      faces.push(`@font-face { font-family: Roboto; font-weight: ${weight};
        unicode-range: ${range}; src: url(data:font/woff2;base64,${bytes.toString('base64')}) format("woff2"); }`);
    }
  }
  return faces.join('\n') + '\n* { font-family: Roboto, sans-serif; }';
}

const fonts = fontCss();

function serve() {
  return Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const path = decodeURIComponent(new URL(req.url).pathname);
      const wanted = join(DIST, path === '/' ? 'index.html' : path);
      const name = (await Bun.file(wanted).exists()) ? wanted : join(DIST, 'index.html');
      return new Response(Bun.file(name), { headers: { 'content-type': TYPES[extname(name)] ?? 'application/octet-stream' } });
    },
  });
}

/** SVG → PNG: без прозрачности (RGB) или с ней (RGBA) — как требует место. */
async function svgPng(browser: Browser, svg: string, size: number, file: string, transparent: boolean) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  await page.setContent(`<html><body style="margin:0;${transparent ? 'background:transparent' : `background:${BRAND.teal}`}">${svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`)}</body></html>`);
  mkdirSync(join(file, '..'), { recursive: true });
  await page.screenshot({ path: file, omitBackground: transparent, clip: { x: 0, y: 0, width: size, height: size } });
  await page.close();
  console.log(`  ${file.replace(`${ROOT}/`, '')}`);
}

async function icons(browser: Browser) {
  console.log('Иконки');
  await svgPng(browser, iconSvg('full'), 1024, join(ASSETS, 'icon.png'), false);
  await svgPng(browser, iconSvg('foreground'), 1024, join(ASSETS, 'adaptive-icon.png'), true);
  await svgPng(browser, iconSvg('background'), 1024, join(ASSETS, 'adaptive-icon-background.png'), false);
  await svgPng(browser, iconSvg('monochrome'), 1024, join(ASSETS, 'adaptive-icon-monochrome.png'), true);
  await svgPng(browser, iconSvg('full'), 48, join(ASSETS, 'favicon.png'), false);
  await svgPng(browser, iconSvg('full'), 512, join(STORE, 'icon/icon-512.png'), false);
}

const ecgLine = (w: number, y: number, amp: number) => {
  const beat = [[0, 0], [60, 0], [70, -0.12], [80, 0], [95, 0], [102, 0.2], [112, -1], [122, 0.7], [132, 0], [160, 0], [178, -0.22], [196, 0], [260, 0]];
  const pts: string[] = [];
  for (let x0 = -40; x0 < w; x0 += 260) for (const [x, v] of beat) pts.push(`${x0 + x},${y + v * amp}`);
  return `<svg width="${w}" height="${y + amp + 10}" style="position:absolute;left:0;top:0"><polyline points="${pts.join(' ')}" fill="none" stroke="${BRAND.trace}" stroke-opacity="0.35" stroke-width="5" stroke-linejoin="round"/></svg>`;
};

// экран — в тонкой рамке телефона, без тени: графика плоская, как в брендбуке студии
const phone = (png: Buffer, width: number, style = '') =>
  `<img src="data:image/png;base64,${png.toString('base64')}" style="width:${width}px;border-radius:${width * 0.05}px;border:${Math.round(width * 0.012)}px solid #0B3F3D;${style}"/>`;

async function page(browser: Browser, w: number, h: number, body: string, file: string) {
  const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
  await p.setContent(`<html><head><style>${fonts}</style></head>
    <body style="margin:0;width:${w}px;height:${h}px;overflow:hidden;position:relative;background:${BRAND.teal};color:#fff">${body}</body></html>`);
  await p.evaluate(async () => {
    await Promise.all(Array.from(document.images, image => image.decode()));
    await document.fonts.ready;
    const title = document.querySelector<HTMLElement>('[data-title]');
    const phone = document.querySelector<HTMLElement>('[data-phone]');
    if (!title || !phone) return;
    if (!document.fonts.check('800 77px Roboto', title.innerText)) throw new Error('Не загрузился шрифт подписи');
    const box = phone.getBoundingClientRect();
    const text = title.getBoundingClientRect();
    if (title.scrollWidth > title.clientWidth + 1 || text.bottom + 24 > box.top || box.bottom > innerHeight) {
      throw new Error('Подпись или экран выходят за границы кадра: ' + title.innerText);
    }
  });
  mkdirSync(join(file, '..'), { recursive: true });
  await p.screenshot({ path: file });
  await p.close();
  console.log(`  ${file.replace(`${ROOT}/`, '')}`);
}

async function graphics(browser: Browser, screens: Record<string, Buffer>) {
  console.log('Графика');
  // 1024 × 500 — графика Google Play и шапка для сайта: знак, название, одна строка
  await page(browser, 1024, 500, `
    ${ecgLine(1024, 462, 34)}
    <div style="position:absolute;left:70px;top:95px">${markSvg(300)}</div>
    <div style="position:absolute;left:430px;top:150px;right:40px">
      <div style="font-weight:800;font-size:92px;letter-spacing:-1px">Анамнез</div>
      <div style="font-size:42px;line-height:1.3;margin-top:8px;opacity:.95">Симулятор врача</div>
    </div>`, join(STORE, 'graphics/feature-1024x500.png'));
  // 1920 × 1080 — обложка для сайта и соцсетей: слева слова, справа два экрана игры
  const a = screens['03-xray.png']; // На снимке уже поставлена метка игрока.
  const b = screens['01-exam.png'];
  const plan = screens['plan.png'];
  if (!a || !b || !plan) throw new Error('Нужны все три изображения для обложек');
  await page(browser, 1920, 1080, `
    ${ecgLine(1920, 960, 90)}
    <div style="position:absolute;left:130px;top:230px;width:820px">
      <div style="display:flex;align-items:center;gap:36px">${markSvg(170)}<div style="font-weight:800;font-size:130px;letter-spacing:-2px">Анамнез</div></div>
      <div style="font-size:52px;line-height:1.28;margin-top:36px">Симулятор врача</div>
      <div style="font-size:34px;line-height:1.4;margin-top:34px;opacity:.9">Выберите вопрос, найдите перелом на снимке и успейте принять следующего пациента.</div>
    </div>
    <div style="position:absolute;left:1006px;top:140px">${phone(a, 400)}</div>
    <div style="position:absolute;left:1440px;top:230px">${phone(b, 380)}</div>`, join(STORE, 'graphics/cover-1920x1080.png'));
  // 1920 × 640 — обложка над названием на странице игры (брендбук студии, «Как игры носят бренд студии»: картина мира
  // игры без надписей, 3 : 1, главное — в средней части 2 : 1): план городской больницы полосой — коридоры, зал
  // ожидания, кабинеты снимков, смотровая, палаты и операционная
  // размеры PNG — из заголовка IHDR
  const [pw, ph] = [plan.readUInt32BE(16), plan.readUInt32BE(20)];
  const h = (1920 * ph) / pw;
  await page(browser, 1920, 640, `<img src="data:image/png;base64,${plan.toString('base64')}" style="position:absolute;left:0;top:${Math.round(320 - COVER_BAND * h)}px;width:1920px"/>`,
    join(STORE, 'graphics/cover-site-1920x640.png'));
}

/** Середина полосы обложки — доля высоты плана: между первым и третьим коридором городской больницы. */
const COVER_BAND = 0.47;

/** Подпись в отдельном поле. Внутри рамки — целиком окно игры с исходными пропорциями. */
async function framed(browser: Browser, raw: Buffer, frame: Frame, file: string) {
  if (!raw || raw.readUInt32BE(16) !== 1080 || raw.readUInt32BE(20) !== 1920) {
    throw new Error(`${frame.file}: нужен исходный кадр 1080 × 1920`);
  }
  const [first, second, extra] = frame.caption.split('\n');
  if (!first || !second || extra !== undefined) throw new Error(`${frame.file}: нужны две строки подписи`);
  const bg = frame.lightFrame ? '#D9F2E8' : BRAND.lens;
  const ink = frame.lightFrame ? BRAND.lens : '#FFFFFF';
  const accent = frame.lightFrame ? BRAND.grid : BRAND.trace;
  await page(browser, 1080, 1920, `
    <div style="position:absolute;inset:0;color:${ink};background:${bg}">
      <div style="position:absolute;top:44px;left:102px;right:102px;display:flex;align-items:center;gap:40px;color:${accent}">
        <div style="white-space:nowrap;font-weight:700;font-size:34px;letter-spacing:4px;text-transform:uppercase">${frame.topic}</div>
        <div style="flex:1;display:flex;align-items:center">
          <div style="height:3px;background:currentColor;flex:1"></div>
          <svg width="168" height="54" viewBox="0 0 168 54">
            <path d="M0 30H20 Q30 11 40 30 H61 L68 40 L81 4 L97 50 L105 30 H123 Q136 8 149 30 H168"
              stroke="currentColor" stroke-width="4" stroke-linejoin="round" fill="none"/>
          </svg>
        </div>
      </div>
      <div data-title style="position:absolute;top:115px;left:100px;right:100px;font-size:77px;font-weight:800;letter-spacing:-1.4px;line-height:1.04;white-space:nowrap">
        ${first}<br>${second}
      </div>
      <img data-phone style="position:absolute;left:98px;top:318px;width:864px;border-radius:34px;border:10px solid ${frame.lightFrame ? BRAND.lens : '#0E292B'}" src="data:image/png;base64,${raw.toString('base64')}">
    </div>`, file);
}

/** Экран телефона: 360 × 640 при плотности 3 — снимок 1080 × 1920. */
const PHONE = { width: 360, height: 640, scale: 3 };
/** Для обложки сайта: лист шириной 640 — план во всю его ширину, при плотности 3,2 — шире 1920 точек. */
const WIDE = { width: 640, height: 1000, scale: 3.2 };

/**
 * Партия из сохранения в слоте `slot` — на экране `path` (оговорка и имя врача — только у
 * меню). Тема — как у телефона (`scheme`): «Как в телефоне» стоит по умолчанию.
 */
async function openShift(browser: Browser, base: string, save: string, slot = 'shift', path = '/shift', scheme: 'light' | 'dark' = 'light', view = PHONE): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: view.width, height: view.height }, deviceScaleFactor: view.scale, colorScheme: scheme });
  await ctx.addInitScript(([key, value]) => localStorage.setItem(key, value), [`anamnez:saves/${slot}.json`, save]);
  const p = await ctx.newPage();
  await p.goto(`${base}${path}`);
  await p.evaluate(() => document.fonts.ready);
  return p;
}

/** Своя больница из сохранения — как её открывает игрок: «Быстрая игра» → «Песочница» → «Продолжить». */
async function openSandbox(browser: Browser, base: string, save: string): Promise<Page> {
  const p = await openShift(browser, base, save, 'sandbox', '/quick');
  await p.getByTestId('menu-sandbox').click();
  await p.getByTestId('restart-continue').click();
  return p;
}

/** Карьера из сохранения — как её открывает игрок: «Кампания» → «Карьера 1» → «Продолжить». */
async function openCampaign(browser: Browser, base: string, save: string, view = PHONE): Promise<Page> {
  const p = await openShift(browser, base, save, 'campaign-1', '/campaign', 'light', view);
  await p.getByTestId('career-1').click();
  await p.getByTestId('career-continue').click();
  return p;
}

const snap = async (p: Page) => Buffer.from(await p.screenshot({ type: 'png' }));

/**
 * Дотянуть призрак помещения до клетки `target` — как пальцем. Участок весь на экране и по
 * центру карты; где призрак — из подписи карты для чтения с экрана («клетка 16, 10»). Жест в
 * вебе может отстать на клетку — тогда ещё раз с того места, где призрак оказался.
 */
async function ghostTo(p: Page, [plotW, plotH]: readonly [number, number], target: [number, number]) {
  const map = p.getByTestId('build-map');
  const point = async (x: number, y: number) => {
    const box = (await map.boundingBox())!;
    const c = 16 * Math.min(box.width / (plotW * 16), box.height / (plotH * 16));
    return { x: box.x + (box.width - plotW * c) / 2 + (x + 0.5) * c, y: box.y + (box.height - plotH * c) / 2 + (y + 0.5) * c };
  };
  const at = async () => {
    const m = /клетка (\d+), (\d+)/.exec((await map.getAttribute('aria-label')) ?? '');
    return m ? [Number(m[1]), Number(m[2])] : undefined;
  };
  for (let i = 0; i < 4; i++) {
    const now = await at();
    if (!now) throw new Error('08-build: не удалось определить клетку кабинета');
    if (now[0] === target[0] && now[1] === target[1]) return;
    const a = await point(now[0] + 2, now[1] + 2);
    const b = await point(target[0] + 2, target[1] + 2);
    await p.mouse.move(a.x, a.y);
    await p.mouse.down();
    await p.mouse.move(b.x, b.y, { steps: 14 });
    await p.waitForTimeout(150);
    await p.mouse.up();
    await p.waitForTimeout(400);
  }
  if ((await at())?.join() === target.join()) return;
  throw new Error(`08-build: призрак не встал в клетку ${target.join(', ')} — он в ${(await at())?.join(', ')}`);
}

/** На телефоне галерея открывается с осмотра. Все снимки делаются одной веб-сборкой. */
async function shots(browser: Browser): Promise<Record<string, Buffer>> {
  console.log('Снимки экрана');
  const { db } = buildDb();
  const server = serve();
  const base = `http://127.0.0.1:${server.port}`;
  const raw: Record<string, Buffer> = {};
  const errors: string[] = [];
  const observe = (p: Page) => p.on('pageerror', e => errors.push(String(e)));
  const capture = async (p: Page, file: string) => {
    await p.evaluate(() => document.fonts.ready);
    await p.waitForTimeout(620);
    raw[file] = await snap(p);
    console.log('  Экран', file);
  };
  try {
    for (const play of [daily, briefing]) {
      const page = await browser.newPage({
        viewport: { width: PHONE.width, height: PHONE.height }, deviceScaleFactor: PHONE.scale,
        locale: 'ru-RU', timezoneId: 'Europe/Moscow', isMobile: true, hasTouch: true, colorScheme: 'light',
      });
      try {
        observe(page);
        await openMenu(page, base);
        await play(page, file => capture(page, file));
      } finally {
        await page.context().close();
      }
    }

    // Подпись V1 появляется вместе с кривой, уже после получения результата.
    let p = await openShift(browser, base, envelope(acsCase(db)), 'shift', '/shift', 'dark');
    observe(p);
    await p.getByTestId('shift-continue').click();
    const strip = p.getByTestId('result-ecg').first();
    await strip.waitFor();
    await strip.getByText('V1', { exact: true }).first().waitFor();
    await strip.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await capture(p, '05-ecg.png');
    await p.context().close();

    // Дежурство. Пауза после приезда скорой в районную больницу.
    p = await openCampaign(browser, base, envelope(districtState(db)));
    observe(p);
    await p.getByTestId('shift-sort').waitFor({ timeout: 30_000 });
    await capture(p, '07-emergency.png');
    await p.context().close();

    // 8. своя больница: готовая амбулатория на участке песочницы — экран стройки, как его
    // открывает игрок: «Быстрая игра» → «Песочница» → «Продолжить» → «Стройка»; призрак
    // второго кабинета врача — на свободном месте справа внизу
    p = await openSandbox(browser, base, envelope(sandboxState(db)));
    observe(p);
    await p.getByTestId('sandbox-build').click();
    await p.getByTestId('build-map').waitFor({ timeout: 20_000 });
    await p.waitForTimeout(700);
    await p.getByTestId('build-tool-room').click();
    await p.getByTestId('room-type-room.office').click();
    await p.getByTestId('build-place').waitFor({ timeout: 5000 });
    await ghostTo(p, db.economy.sandbox.plot, [31, 19]);
    await capture(p, '08-build.png');
    await p.context().close();

    if (want('graphics')) {
      // Обложка сайта: план городской больницы главы 4 на третий день — без надписей (брендбук студии): подписи
      // помещений и значки очереди спрятаны, остаётся рисунок
      p = await openCampaign(browser, base, envelope(cityState(db)), WIDE);
      observe(p);
      const map = p.getByTestId('clinic-map');
      await map.waitFor({ timeout: 30_000 });
      await p.addStyleTag({ content: '[data-testid="clinic-map"] [dir="auto"], [data-testid^="sign-"] { visibility: hidden !important; }' });
      await p.waitForTimeout(800);
      raw['plan.png'] = Buffer.from(await map.screenshot({ type: 'png' }));
      await p.context().close();
    }
  } finally {
    server.stop(true);
  }
  if (errors.length) throw new Error(errors.join('\n'));
  for (const frame of CAPTIONS) {
    await framed(browser, raw[frame.file], frame, join(STORE, 'screenshots/phone', frame.file));
  }
  return raw;
}

if (import.meta.main) {
  if (only && !['icons', 'graphics', 'shots'].includes(only)) throw new Error('Неизвестный набор материалов ' + only);
  const browser = await chromium.launch();
  try {
    if (want('icons')) await icons(browser);
    const screens = want('shots') || want('graphics') ? await shots(browser) : {};
    if (want('graphics')) await graphics(browser, screens);
  } finally {
    await browser.close();
  }
}
