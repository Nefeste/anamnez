// Один и тот же первый снимок. До события готовности не делаем снимков экрана,
// кроме контрольного прогона с --during. Время браузера не даёт частоту кадров телефона.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { chromium } from 'playwright';

const dir = resolve(process.argv[2] ?? 'tools/e2e/out/film-time');
const root = resolve(process.env.BUILD ?? 'dist-web');
const during = process.argv.includes('--during');
mkdirSync(dir, { recursive: true });
const base = join(root, '_expo/static/js/web');
const js = createHash('sha256').update(readFileSync(join(base, readdirSync(base).find(f => f.startsWith('index-') && f.endsWith('.js'))))).digest('hex');
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: process.env.CHROMIUM_PATH ? ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] : [],
});
const origin = 'http://localhost/';
const viewport = { width: 360, height: 740 };
const page = await browser.newPage({ viewport, hasTouch: true, isMobile: true, locale: 'ru-RU', timezoneId: 'Asia/Almaty', deviceScaleFactor: 1 });
const events = [], captures = [], png = [];
page.on('response', r => {
  const url = new URL(r.url());
  if (url.pathname.startsWith('/briefing/')) png.push({ path: url.pathname, status: r.status(), type: r.headers()['content-type'] });
});
const id = k => page.locator('[data-testid="' + k + '"]:visible').last();
const tap = async k => { await id(k).tap(); await page.waitForTimeout(450); };
page.on('pageerror', e => events.push(e.message));
await page.route('**/*', async route => {
  const u = new URL(route.request().url());
  if (u.origin !== new URL(origin).origin) return route.abort();
  const file = resolve(root, '.' + decodeURIComponent(u.pathname));
  if (file !== root && !file.startsWith(root + sep)) return route.abort();
  await route.fulfill({ path: statSync(file, { throwIfNoEntry: false })?.isFile() ? file : join(root, 'index.html') });
});
// Для шага 2 первой «Летучки» дата не нужна. Часы браузера оставляем настоящими.
await page.addInitScript(() => {
  localStorage.setItem('anamnez:saves/settings.json', JSON.stringify({
    schemaVersion: 1, savedAt: 'e2e', data: { music: 0, sound: 0, ambience: false },
  }));
});
try {
  await page.goto(origin);
  for (const k of ['accept-disclaimer', 'doctor-portrait-2', 'doctor-submit','menu-briefing',
    'interview-topic-0', 'interview-guess-1', 'interview-other', 'interview-guess-1']) await tap(k);
  await id('interview-difference').waitFor({ state: 'visible' });
  const button = await id('interview-next').boundingBox();
  await page.evaluate(() => {
    const timeline = {};
    const time = () => Math.round(performance.now() - timeline.start);
    const frames = [];
    const longTasks = [];
    const state = k => document.querySelector('[data-testid="' + k + '"]');
    window.measurement = new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (state('film-loading')) timeline.status ??= time();
        if (state('viewer-picture')?.querySelector('canvas')) timeline.canvas ??= time();
        if (state('film-failed')) timeline.failed ??= time();
        if (state('film-ready') && timeline.ready == null) {
          timeline.ready = time();
          requestAnimationFrame(() => {
            timeline.paint = time();
            requestAnimationFrame(() => {
              timeline.after = time();
              observer.disconnect();
              const gaps = frames.map((ms, i) => i ? ms - frames[i - 1] : ms);
              resolve({ timeline, frames: frames.length, largestGap: Math.max(...gaps), longTasks });
            });
          });
        }
      });
      const frame = () => {
        if (timeline.after == null) { frames.push(time()); requestAnimationFrame(frame); }
      };
      window.addEventListener('pointerdown', () => {
        timeline.start = performance.now();
        if (PerformanceObserver.supportedEntryTypes.includes('longtask')) {
          const q = new PerformanceObserver(list => {
            for (const e of list.getEntries()) longTasks.push([Math.round(e.startTime - timeline.start), Math.round(e.duration)]);
          });
          q.observe({ type: 'longtask' });
        }
        requestAnimationFrame(frame);
        observer.observe(document.body, { childList: true, attributes: true, subtree: true });
      }, { capture: true, once: true });
    });
  });
  const start = Date.now();
  await page.touchscreen.tap(button.x + button.width / 2, button.y + button.height / 2);
  const inputMs = Date.now() - start;
  if (during) for (const [name, delay] of [['a', 0], ['b', 60], ['c', 115], ['d', 180]]) {
    if (delay) await page.waitForTimeout(delay);
    const from = Date.now() - start;
    await page.screenshot({ path: join(dir, name + '.png') });
    captures.push([name, from, Date.now() - start]);
  }
  await id('film-ready').waitFor({ timeout: 40000, state: 'visible' });
  const result = await page.evaluate(() => window.measurement);
  const hostMs = Date.now() - start;
  const { timeline: t } = result;
  assert(t.status >= 0 && t.status <= t.canvas && t.canvas <= t.ready && t.ready <= t.after && !t.failed);
  await page.screenshot({ path: join(dir, 'first.png') });
  assert.deepEqual(events, []);
  const data = { js, browser: browser.version(), viewport, during, png, inputMs, hostMs, events, captures, ...result };
  writeFileSync(join(dir, 'timing.json'), JSON.stringify(data, null, 2) + '\n');
  console.log(JSON.stringify(data));
} finally {
  await browser.close();
}
