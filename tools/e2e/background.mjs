// Проверка веб-игры при настоящей смене видимости вкладки Chrome.
// node tools/e2e/background.mjs [папка] после npm run export:web.
// В Playwright все страницы получают принудительный фокус. Для этой проверки
// в одноразовой копии драйвера выключаем только эмуляцию фокуса. Не меняем
// node_modules проекта, игру, document.visibilityState и обработчики игры.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { listen, status, record } from './capture-audio.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(process.argv[2] ?? join(here, 'out/background'));
const root = resolve(here, '../../dist-web');
const entry = join(root, '_expo/static/js/web');
const files = readdirSync(entry).filter(f => /^index-.*\.js$/.test(f));
assert.equal(files.length, 1);
const proof = {
  js: createHash('sha256').update(readFileSync(join(entry, files[0]))).digest('hex'),
  date: '2026-12-24', viewport: { width: 360, height: 740 }, cycles: [], errors: [],
};
const origin = 'http://localhost/';
const pause = ms => new Promise(done => setTimeout(done, ms));
mkdirSync(out, { recursive: true });
const driver = mkdtempSync(join(tmpdir(), 'anamnez-visible-'));

async function realFocus() {
  const req = createRequire(import.meta.url);
  const pkg = req.resolve('playwright-core/package.json');
  proof.playwright = JSON.parse(readFileSync(pkg, 'utf8')).version;
  cpSync(dirname(pkg), driver, { recursive: true });
  const page = join(driver, 'lib/server/chromium/crPage.js');
  const code = readFileSync(page, 'utf8');
  const command = 'this._client.send("Emulation.setFocusEmulationEnabled", { enabled: true })';
  assert.equal(code.split(command).length, 2, 'Изменился драйвер. Проверьте настройку фокуса в новой версии.');
  writeFileSync(page, code.replace(command, command.replace('true', 'false')));
  return (await import(pathToFileURL(join(driver, 'index.mjs')).href)).chromium;
}

async function run(browser) {
  proof.browser = browser.version();
  const context = await browser.newContext({
    viewport: proof.viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
    locale: 'ru-RU', timezoneId: 'Asia/Almaty',
  });
  const p = await context.newPage();
  p.setDefaultTimeout(60000);
  p.on('pageerror', e => proof.errors.push(e.message));
  await p.route('**/*', async route => {
    const u = new URL(route.request().url());
    if (u.origin !== new URL(origin).origin) return route.abort();
    const f = resolve(root, '.' + decodeURIComponent(u.pathname));
    if (f !== root && !f.startsWith(root + sep)) return route.abort();
    await route.fulfill({ path: statSync(f, { throwIfNoEntry: false })?.isFile() ? f : join(root, 'index.html') });
  });
  await listen(p);
  await p.clock.setFixedTime(new Date(proof.date + 'T09:00:00Z'));
  await p.addInitScript(() => {
    window.visibilityLog = [];
    document.addEventListener('visibilitychange', () => window.visibilityLog.push(document.visibilityState));
  });
  const client = await context.newCDPSession(p);
  const { targetInfo } = await client.send('Target.getTargetInfo');
  const id = key => p.locator('[data-testid="' + key + '"]:visible').last();
  const tap = async key => { await id(key).tap(); await pause(520); };
  const words = async key => (await id(key).innerText()).replace(/\s+/g, ' ');
  const snap = tag => p.screenshot({ path: join(out, tag + '.png') });
  const state = async () => ({
    patient: await words('visit-complaints'), clock: await words('visit-clock'),
    next: await words('visit-pending'), wait: await words('visit-wait'),
  });
  const playing = x => x.media.filter(t => !t.paused && t.gain > 0).map(t => t.file.split('.')[0]).sort();
  const visible = () => p.evaluate(() => document.visibilityState);
  await p.goto(origin);
  await id('accept-disclaimer').waitFor({ state: 'visible' });
  await p.evaluate(() => window.gameCapture.stream);
  await tap('accept-disclaimer'); await tap('doctor-portrait-2'); await tap('doctor-submit');
  await tap('menu-daily'); await tap('daily-' + proof.date);
  await tap('exam-exam.ask_onset'); await tap('tab-order');
  for (const [key, search] of [['hba1c', 'гликированный'], ['glucose_lab', 'глюкоза крови натощак']]) {
    await id('order-search').fill(search); await tap('exam-exam.' + key);
  }
  await tap('order-send');
  await id('visit-pending').waitFor({ state: 'visible' });
  await pause(1900);
  proof.before = await state();
  assert.match(proof.before.clock, /08:12.*650/);
  assert.match(proof.before.next, /08:52.*09:37/);
  await snap('before');
  assert.equal(await visible(), 'visible');
  const first = await status(p);
  assert.deepEqual(playing(first), ['music-shift']);
  const start = first.log.length;
  for (let i = 1; i <= 2; i++) {
    // Открываем соседнюю вкладку в том же окне, не отправляем искусственные события.
    const { targetId } = await client.send('Target.createTarget', {
      url: 'about:blank', newWindow: false, browserContextId: targetInfo.browserContextId, background: false,
    });
    await client.send('Target.activateTarget', { targetId });
    await pause(750);
    assert.equal(await visible(), 'hidden');
    const off = await status(p);
    assert.deepEqual(playing(off), []);
    await pause(1100);
    const end = await status(p);
    assert.deepEqual(playing(end), []);
    const silence = await record(p, join(out, 'hidden-' + i + '.wav'), off.frames, end.frames);
    assert(silence.end > silence.start + 3000, 'нет отсчётов в фоне');
    assert.equal(silence.peak, 0);
    await client.send('Target.activateTarget', { targetId: targetInfo.targetId });
    await client.send('Target.closeTarget', { targetId });
    await pause(1600);
    assert.equal(await visible(), 'visible');
    const on = await status(p);
    assert.deepEqual(playing(on), ['music-shift']);
    await pause(1600);
    const music = await record(p, join(out, 'back-' + i + '.wav'), on.frames);
    assert(music.rms > 0.00018 && music.peak < 1);
    const after = await state();
    assert.deepEqual(after, proof.before);
    await snap('back-' + i);
    proof.cycles.push({ silence, music, after });
  }
  proof.visibility = await p.evaluate(() => window.visibilityLog);
  assert.deepEqual(proof.visibility.slice(-4), ['hidden', 'visible', 'hidden', 'visible']);
  proof.plays = (await status(p)).log.slice(start).filter(x => x.event === 'playing').map(x => x.file.split('.')[0]);
  assert.deepEqual(proof.plays, ['music-shift', 'music-shift'], 'повторён одноразовый звук');
  await tap('visit-wait');
  assert.match(await words('visit-clock'), /08:52/);
  assert.match(await words('visit-wait'), /45 мин/);
  assert.deepEqual(proof.errors, []);
  proof.passed = true;
  console.log(proof.js, proof.browser, proof.visibility, proof.plays);
}
let browser;
try {
  const chromium = await realFocus();
  browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH || undefined,
    ignoreDefaultArgs: ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'],
    args: process.env.CHROMIUM_PATH ? ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] : [],
  });
  await run(browser);
} finally {
  writeFileSync(join(out, 'proof.json'), JSON.stringify(proof, null, 2) + '\n');
  await browser?.close();
  rmSync(driver, { recursive: true, force: true });
}
