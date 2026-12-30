// Проверка обновления с опубликованного тега v1.1.17 на 1.1.19.
// node tools/e2e/rustore-update.mjs /путь/к/прежнему/dist-web [папка-отчёта]
// Два экспорта, один адрес и один профиль браузера. Запись создаёт сама игра.
// Переключение файлов не заменяет установку поверх APK и проверку подписи.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = dirname(fileURLToPath(import.meta.url));
if (!process.argv[2]) throw Error('Укажите папку dist-web версии 1.1.17');
const current = resolve(here, '../../dist-web');
const earlier = resolve(process.argv[2]);
const out = resolve(process.argv[3] ?? join(here, 'out/rustore-update'));
const js = root => {
  const dir = join(root, '_expo/static/js/web');
  const names = readdirSync(dir).filter(n => /^index-.*\.js$/.test(n));
  assert.equal(names.length, 1);
  return createHash('sha256').update(readFileSync(join(dir, names[0]))).digest('hex');
};
const log = { previous: js(earlier), target: js(current), errors: [] };
assert.notEqual(log.previous, log.target);
const url = 'http://localhost/';
const day = '2026-12-23';
let root = earlier;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const p = await browser.newPage({ viewport:{width:360,height:740}, hasTouch:true, isMobile:true,
  locale:'ru-RU', colorScheme:'light', timezoneId:'Europe/Moscow' });
p.on('pageerror', error => log.errors.push(error.message));
p.setDefaultTimeout(45000);
await p.route('**/*', route => {
  const u = new URL(route.request().url());
  const f = resolve(root, '.' + decodeURIComponent(u.pathname));
  if (u.origin !== new URL(url).origin || (f !== root && !f.startsWith(root + sep))) return route.abort();
  return route.fulfill({ path: statSync(f,{throwIfNoEntry:false})?.isFile() ? f : join(root,'index.html') });
});
await p.clock.install({ time: new Date(day+'T08:30:00Z') });
const id = key => p.locator('[data-testid="'+key+'"]:visible').last();
const wait = ms => p.evaluate(n => new Promise(done => setTimeout(done,n)), ms);
const tap = async key => { await id(key).tap(); await wait(510); };
const read = async key => (await id(key).innerText()).replace(/\s+/g,' ');
const save = name => p.evaluate(n => JSON.parse(localStorage.getItem('anamnez:saves/'+n+'.json')),name);
const shot = async name => {
  await p.locator('#splash').waitFor({state:'detached'});
  await p.evaluate(() => document.fonts.ready);
  await wait(400);
  await p.screenshot({path:join(out,name+'.png')});
  console.log(name);
};
const home = async () => { await p.goto(url); await id('menu-briefing').waitFor(); };
const version = async v => {
  await tap('menu-settings'); await tap('settings-about');
  const shown = await read('about-version');
  assert(shown.includes(v),shown);
  await home();
  return shown;
};
try {
  await p.goto(url);
  await tap('accept-disclaimer');await tap('doctor-portrait-2');await tap('doctor-submit');
  log.from = await version('1.1.17');
  const profile = await read('menu-badge');
  await tap('menu-briefing');
  await tap('interview-topic-0');await tap('interview-guess-0');await tap('interview-next');
  await id('film-ready').waitFor();await tap('film-show');await tap('film-next');
  await tap('lab-1');await tap('lab-2');
  const b = await save('briefing');
  assert.equal(b.schemaVersion,3);
  assert.equal(b.data.deck,'mixed');
  assert.deepEqual(b.data.results,[true,null]);
  assert.deepEqual(b.data.lab.order,[1,2]);
  const order = await read('lab-order');
  const total = await read('lab-total');
  await shot('before-queue');
  await home();await tap('menu-daily');await tap('daily-'+day);
  await tap('exam-exam.ask_onset');await id('done-exam.ask_onset').waitFor();
  const unfinished = await save('daily');
  const record = unfinished.data[day];
  assert.equal(record.base,88);
  assert(record.steps.length>0);
  const stateOfVisit = async () => [await read('visit-complaints'),await read('visit-clock'),await read('done-exam.ask_onset')];
  const visit = await stateOfVisit();
  await shot('before-day');

  root = current;
  await home();
  log.to = await version('1.1.19');
  assert.equal(await read('menu-badge'),profile);
  assert.deepEqual((await save('daily')).data[day],record);
  await tap('menu-daily');await tap('daily-'+day);await tap('tab-ask');
  await id('done-exam.ask_onset').waitFor();
  assert.deepEqual(await stateOfVisit(),visit);
  log.day = {date:day,base:record.base,steps:record.steps.length,matched:['complaint','clock','answer','steps']};
  await shot('after-day');

  await home(); await tap('menu-briefing');await id('lab-order').waitFor();
  assert.equal(await read('lab-order'),order);
  assert.equal(await read('lab-total'),total);
  await shot('after-queue');
  await tap('lab-0');await tap('lab-check');await tap('lab-next');
  const upgraded = await save('briefing');
  assert.equal(upgraded.schemaVersion,5);
  assert.equal(upgraded.data.deck,'mixed');
  assert.equal(upgraded.data.programme,'classic');
  assert.deepEqual(upgraded.data.results,[true,null,true]);
  await shot('carried-score');
  await tap('briefing-again');await id('film-ready').waitFor();
  const next = (await save('briefing')).data;
  assert.equal(next.programme,'course');
  assert.equal(next.deck,'contrast');
  assert.equal(next.number,1);
  assert.deepEqual(next.recent,[2]);
  assert.deepEqual(next.results,[]);
  await tap('film-show');await tap('film-next');
  for (const n of [2,0,1]) await tap('lab-'+n);
  await tap('lab-check');await tap('lab-next');await tap('interview-topic-0');
  await id('interview-forecast').waitFor();
  await shot('new-forecast');
  log.briefing = {schema:[b.schemaVersion,upgraded.schemaVersion],order:b.data.lab.order,orderText:order,total,
    carried:upgraded.data.programme,score:upgraded.data.results,following:next.programme,history:next.recent};
  assert.deepEqual(log.errors,[]);
  console.log(JSON.stringify(log));
} catch (e) {
  console.error('Экран',p.url(),(await p.locator('body').innerText()).slice(0,430));
  await p.screenshot({path:join(out,'failure.png')});
  throw e;
} finally {
  writeFileSync(join(out,'result.json'),JSON.stringify(log,null,2)+'\n');
  await browser.close();
}
