// После npm run export:web. Запуск node tools/e2e/sound.mjs [папка результата].
import assert from 'node:assert/strict';
import { mkdirSync, statSync, writeFileSync, readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { listen, status, record } from './capture-audio.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../dist-web');
const out = resolve(process.argv[2] ?? join(here, 'out/audio'));
const files = readdirSync(join(root, '_expo/static/js/web')).filter(x => x.startsWith('index-') && x.endsWith('.js'));
assert.equal(files.length, 1);
const js = createHash('sha256').update(readFileSync(join(root, '_expo/static/js/web', files[0]))).digest('hex');
mkdirSync(out, { recursive: true });
const url = 'http://localhost/';
const errors = [];
const runs = [];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: process.env.CHROMIUM_PATH ? ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] : [],
});

async function pass(mute) {
  const page = await browser.newPage({
    viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true,
    deviceScaleFactor: 1, locale: 'ru-RU', timezoneId: 'Asia/Almaty',
  });
  page.setDefaultTimeout(60000);
  page.on('pageerror', e => errors.push(e.message));
  page.on('response', r => { if (r.status() >= 400) errors.push(r.url()); });
  await page.route('**/*', async route => {
    const request = new URL(route.request().url());
    if (request.origin !== new URL(url).origin) return route.abort();
    const wanted = resolve(root, '.' + decodeURIComponent(request.pathname));
    if (wanted !== root && !wanted.startsWith(root + sep)) return route.abort();
    const path = statSync(wanted, { throwIfNoEntry: false })?.isFile() ? wanted : join(root, 'index.html');
    await route.fulfill({ path });
  });
  const clips = [];
  const id = name => page.locator('[data-testid="' + name + '"]:visible').last();
  const show = name => id(name).waitFor({ state: 'visible' });
  const wait = ms => page.evaluate(ms => new Promise(r => setTimeout(r, ms)), ms);
  const tap = async (name, gap = 430) => { await id(name).tap(); await wait(gap); };
  const home = async () => { await page.goBack(); await show('menu-briefing'); };
  const frame = async () => (await status(page)).frames;
  const audible = async () => (await status(page)).media.filter(m => m.loop && m.gain > 0 && !m.paused).map(m => m.file.split('.')[0]).sort();
  const cut = async (name, from, silent = mute) => {
    const file = (mute ? 'off-' : 'on-') + name + '.wav';
    const stats = await record(page, join(out, file), from);
    console.log(file, stats);
    clips.push({ file, ...stats });
    assert(stats.end > stats.start + 3000, 'нет аудиокадров ' + file);
    assert(stats.peak < 0.999, 'перегрузка ' + file);
    if (silent) assert.equal(stats.peak, 0, 'ожидали тишину ' + file);
    else assert(stats.rms > 0.00018, 'не слышно ' + file);
  };
  const started = async key => (await status(page)).log.filter(e => e.event === 'playing' && e.file.startsWith(key + '.')).length;
  const shot = name => page.screenshot({ path: join(out, (mute ? 'off-' : 'on-') + name + '.png') });
  await listen(page);
  if (mute) await page.addInitScript(() => {
    const slot = 'anamnez:saves/settings.json';
    if (!localStorage.getItem(slot)) localStorage.setItem(slot, JSON.stringify({
      schemaVersion: 1, savedAt: 'e2e', data: { sound: 0, music: 0 },
    }));
  });
  const trace = { mute, clips };
  runs.push(trace);
  try {
    await page.goto(url);
    await show('accept-disclaimer');
    await page.evaluate(() => window.gameCapture.stream);
    assert.deepEqual((await status(page)).media, [], 'звучание до первого касания');
    await tap('accept-disclaimer');
    await tap('doctor-portrait-2');
    await tap('doctor-submit');
    await show('menu-briefing');
    await wait(1800);
    await cut('menu', 0);
    assert.deepEqual(await audible(), mute ? [] : ['music-menu']);
    await tap('menu-settings');
    await show('sound-0');
    if (!mute) {
      await tap('music-0');
      let begin = await frame(); await wait(650);
      await cut('music-stop', begin, true);
      begin = await frame();
      await tap('sound-1', 900);
      await cut('quiet', begin);
      const quiet = clips.at(-1);
      begin = await frame();
      await tap('sound-3', 900);
      await cut('loud', begin);
      const loud = clips.at(-1);
      assert(quiet.peak > 0 && loud.peak > quiet.peak * 2);
      await tap('sound-0');
      begin = await frame(); await wait(700);
      await cut('stopped', begin, true);
      await tap('music-2');
      assert.deepEqual(await audible(), ['music-menu']);
      await tap('sound-3', 1100);
    }
    await home();
    await tap('menu-briefing');
    await show('interview-topic-0');
    await wait(1300);
    assert.deepEqual(await audible(), mute ? [] : ['music-briefing']);
    const intro = await frame();
    await tap('interview-topic-0', 900);
    await tap('interview-guess-1', 850);
    await show('interview-result');
    await cut('choice', intro);
    await tap('interview-next');
    await show('film-show');
    await show('viewer-picture');
    await show('film-ready');
    await wait(1100);
    const film = await frame();
    await tap('viewer-picture', 720);
    await tap('film-check', 750);
    await show('film-next');
    await cut('picture', film);
    await tap('film-next');
    await show('lab-0');
    const lab = await frame();
    await tap('lab-0'); await tap('lab-undo');
    for (const n of [0, 2, 1]) await tap('lab-' + n, 590);
    const b = await id('lab-check').boundingBox();
    const count = await started('stamp');
    for (let i = 0; i < 2; i++) await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    await show('lab-scale'); await wait(1000);
    assert.equal(await started('stamp') - count, mute ? 0 : 1);
    await cut('lab', lab);
    await shot('lab');
    const result = await id('lab-result').innerText();
    await tap('lab-retry');
    const fix = await frame();
    for (const n of [1, 2, 0]) await tap('lab-' + n, 520);
    await tap('lab-check', 850);
    await cut('retry', fix);
    assert.equal(await id('lab-retry').count(), 0);
    const faster = await id('lab-result').innerText();
    await tap('lab-next');
    await show('briefing-result');
    const score = await id('briefing-result').innerText();
    trace.outcomes = { result, faster, score };
    await shot('summary');
    await tap('briefing-back');
    await show('menu-quick');
    await tap('menu-quick'); await tap('menu-shift');
    await tap('shift-start');
    await show('shift-clock'); await wait(1450);
    assert.deepEqual(await audible(), mute ? [] : ['ambient', 'music-shift']);
    const clinic = await frame();
    await wait(2500);
    await cut('clinic', clinic);
    await shot('clinic');
    trace.playback = await status(page);
    if (mute) assert.deepEqual(trace.playback.media, []);
    else {
      assert.equal((await started('tap')) > 0, true);
      assert.equal((await started('tubes')) > 0, true);
      assert.equal((await started('page')) > 0, true);
    }
    assert.equal(trace.playback.log.filter(e => e.event === 'error').length, 0);
    return trace.outcomes;
  } catch (error) {
    await shot('failure').catch(() => {});
    trace.playback = await status(page).catch(() => undefined);
    console.error('На экране', page.url(), (await page.locator('body').innerText()).slice(0, 330));
    throw error;
  } finally {
    await page.close();
  }
}

try {
  console.log('Сборка', js);
  const a = await pass(false);
  const b = await pass(true);
  assert.deepEqual(a, b, 'звук меняет ответ или итог');
  assert.deepEqual(errors, []);
  console.log('Проверено со звуком и без него', a);
} finally {
  writeFileSync(join(out, 'audio.json'), JSON.stringify({ js, version: browser.version(), errors, runs }, null, 2));
  await browser.close();
}
