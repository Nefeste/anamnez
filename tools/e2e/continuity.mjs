// После веб-экспорта запустить node tools/e2e/continuity.mjs [папка]. Даты фиксированы для базы 88.
import assert from 'node:assert/strict';
import { readdirSync, statSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, sep, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { markEdge, seeTape } from './result-controls.mjs';
import { recapTest } from './briefing-recap.mjs';
import { branching } from './briefing-resume.mjs';
import { signals } from './briefing-signals.mjs';
import { courseRun } from './briefing-course.mjs';
import { interviewChoice, reasonTrail } from './interview-choice.mjs';
import { twoVisits } from './two-visits.mjs';
import { faces, labImpact } from './measurement-history.mjs';
import { exactDecision, sampleOrder, twoAlerts } from './day-precision.mjs';
import { compareStory, farRows } from './second-look.mjs';
import { earnedGoal, foldNew } from './earned-goal.mjs';
import { holdReply, longTalk, movedForm } from './patient-place.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(process.env.BUILD ?? join(here, '../../dist-web'));
const out = resolve(process.argv[2] ?? join(here, 'out/continuity'));
const large = process.argv.includes('--large');
const date = '2026-12-24';
// Сохранение прежнего приёма проверяется отдельно. Начатый приём с двумя
// нажатиями на одну гипотезу оставляет пустой ряд, но уже имеет журнал шагов.
const carried = process.argv.includes('--clarify') || process.argv.includes('--legacy');
if (carried && !['--schedule', '--clarify', '--review'].some(f => process.argv.includes(f))) {
  throw Error('Для старого журнала укажите --schedule, --clarify или --review');
}
const js = join(root, '_expo/static/js/web');
const fingerprint = createHash('sha256').update(readFileSync(join(js, readdirSync(js).find(n => n.startsWith('index-'))))).digest('hex');
mkdirSync(out, { recursive: true });
const origin = 'http://localhost/';
const log = { fingerprint, large, carried, samples: {}, issues: [] };
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH || undefined,
  args: process.env.CHROMIUM_PATH ? ['--use-gl=angle', '--use-angle=gl-egl', '--ignore-gpu-blocklist'] : [],
});
const viewport = large ? { width: 360, height: 640 } : { width: 360, height: 740 };
const p = await browser.newPage({ viewport, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
  locale: 'ru-RU', timezoneId: 'Asia/Almaty', colorScheme: large ? 'dark' : 'light' });
p.setDefaultTimeout(45000);
p.on('pageerror', e => log.issues.push(e.message));
await p.route('**/*', async request => {
  const u = new URL(request.request().url());
  if (u.origin !== new URL(origin).origin) return request.abort();
  const f = resolve(root, '.' + decodeURIComponent(u.pathname));
  if (f !== root && !f.startsWith(root + sep)) return request.abort();
  await request.fulfill({ path: statSync(f, { throwIfNoEntry: false })?.isFile() ? f : join(root, 'index.html') });
});
await p.clock.setFixedTime(new Date(date + 'T09:00:00Z'));
await p.addInitScript(({ large, carried, date }) => {
  const slot = 'anamnez:saves/daily.json';
  if (carried && !localStorage.getItem(slot)) {
    localStorage.setItem(slot, JSON.stringify({ schemaVersion: 1, savedAt: '2026-12-24T08:00:00Z',
      data: { [date]: { base: 88, pick: 1, steps: [{ hyp: 'cond.arvi' }, { hyp: 'cond.arvi' }] } },
    }));
  }
  if (large && !localStorage.getItem('anamnez:saves/settings.json')) {
    localStorage.setItem('anamnez:saves/settings.json', JSON.stringify({
      schemaVersion: 1, savedAt: 'e2e', data: { music: 0, sound: 0, textScale: 1.3, lessMotion: true },
    }));
  }
  // Даже промежуточную чужую карту нельзя показывать при восстановлении.
  window.visibleTitles = [];
  const observer = new MutationObserver(() => {
    const el = document.querySelector('[data-testid="visit-complaints"]');
    const title = el?.innerText?.split('\n')[0];
    if (title && window.visibleTitles.at(-1) !== title) window.visibleTitles.push(title);
  });
  observer.observe(document, { childList: true, subtree: true, characterData: true });
}, { large, carried, date });
const id = n => p.locator('[data-testid="' + n + '"]:visible').last();
const show = n => id(n).waitFor({ state: 'visible' });
const seen = n => id(n).count();
const words = async n => (await id(n).innerText()).replace(/\s+/g, ' ');
const wait = n => p.evaluate(ms => new Promise(done => setTimeout(done, ms)), n);
const tap = async (n, delay = 490) => { await id(n).tap(); await wait(delay); };
const shot = async n => { await p.screenshot({ path: join(out, n + '.png') }); console.log(n); };
const order = async (exam, name) => {
  await id('order-search').fill(name);
  await tap('exam-exam.' + exam);
};
const captureVisit = async () => [await words('visit-complaints'), await words('visit-clock'), await words('visit-pending')];
const decide = async () => {
  await tap('visit-decide'); await tap('dx-cond.diabetes2_new'); await tap('decision-to-plan');
  await tap('setting-home'); await tap('visit-finish'); await show('visit-truth');
};
const board = async () => {
  await tap('tab-card');
  assert.equal(await seen('known-unclear-exam.ask_onset'), 0);
  await show('part-results');
  await shot('known');
};
// В первом кадре после замены кнопки уже есть читаемый ответ.
// Снимаем прозрачность самой записи и её контейнеров в первом кадре отрисовки.
async function arrival(action, row, name) {
  await p.evaluate(key => {
    window.incoming = new Promise(done => {
      const observer = new MutationObserver(() => {
        const el = document.querySelector('[data-testid="' + key + '"]');
        if (!el) return;
        observer.disconnect();
        requestAnimationFrame(() => {
          let opacity = 1;
          for (let e = el; e; e = e.parentElement) {
            const style = getComputedStyle(e);
            opacity *= style.visibility === 'visible' ? Number(style.opacity) : 0;
          }
          done({ opacity, height: el.getBoundingClientRect().height, text: el.innerText.trim() });
        });
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    });
  }, row);
  await id(action).tap();
  await show(row);
  const sample = await p.evaluate(() => window.incoming);
  log.samples[name] = sample;
  assert.equal(sample.opacity, 1, name);
  assert(sample.height > 0 && sample.text.length > 6, name);
  await shot(name);
  await wait(500);
}
async function promptInView(locator, key) {
  const visible = await locator.evaluate(el => {
    const bounds = el.getBoundingClientRect();
    let top = 0, bottom = window.innerHeight;
    for (let e = el.parentElement; e; e = e.parentElement) {
      if (getComputedStyle(e).overflowY !== 'visible') {
        const box = e.getBoundingClientRect();
        top = Math.max(top, box.top);
        bottom = Math.min(bottom, box.bottom);
      }
    }
    return { top, bottom, from: bounds.top, to: bounds.bottom };
  });
  log.samples[key] = visible;
  assert(visible.from >= visible.top - 1 && visible.to <= visible.bottom + 1, key + ' частично скрыт');
}
// Бланк с уже просмотренной ЭКГ. Перед «Подождать» игрок находится у нового штампа.
async function followReport() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order'); await tap('order-sec-rapid'); await tap('exam-exam.ecg');
  await tap('order-send'); await tap('visit-wait', 1300);
  await show('ready-exam.ecg');
  await tap('order-sec-lab'); await tap('exam-exam.cbc');
  await tap('order-send', 1100);
  const exam = id('done-exam.cbc');
  const panel = id('pane-order');
  const measure = async (name) => {
    const data = await panel.evaluate(node => {
      const bounds = el => {
        const row = el.getBoundingClientRect();
        return [row.top, row.bottom];
      };
      return {
        cbc: bounds(node.querySelector('[data-testid="done-exam.cbc"]')),
        tape: bounds(node.querySelector('[data-testid="done-exam.ecg"]')),
        viewport: bounds(node), offset: node.scrollTop,
      };
    });
    log.samples[name] = data;
    await shot(name);
    return data;
  };
  await show('stamp-exam.cbc');
  await panel.evaluate(node => {
    const r = node.querySelector('[data-testid="done-exam.cbc"]').getBoundingClientRect();
    node.scrollTop += r.top - node.getBoundingClientRect().top - 70;
  });
  await wait(550);
  const before = await measure('pending');
  assert(before.cbc[0] >= before.viewport[0] && before.cbc[1] <= before.viewport[1], 'штамп не виден');
  await id('visit-wait').tap();
  await show('ready-exam.cbc');
  await measure('first');
  await wait(1300); const after = await measure('arrived');
  const time = await words('visit-clock');
  await tap('ready-exam.cbc'); await shot('report');
  assert.match(await words('ready-sheet'), /Общий анализ крови.*Лейкоциты/);
  await tap('ready-sheet-close');
  await wait(700);
  const back = await measure('returned');
  assert.equal(await words('visit-clock'), time);
  assert.match(await exam.innerText(), /Новое/);
  for (const row of [after, back]) {
    assert(row.cbc[0] >= row.viewport[0] - 1 && row.cbc[0] + 110 <= row.viewport[1] + 1,
      'на экране должен быть анализ, а не лента ' + JSON.stringify(row));
  }
  assert(Math.abs(after.cbc[0] - back.cbc[0]) <= 1);
  await promptInView(exam.getByText(/Лейкоциты/).first(), 'leukocytes');
  // Поиск в бланке принадлежит игроку. При фильтре на другую строку
  // новый результат всё равно открывается из уведомления и не стирает запрос.
  await order('hba1c', 'гликированный');
  await order('glucose_lab', 'глюкоза крови натощак');
  await tap('order-send');
  await id('order-search').fill('ЭКГ');
  await wait(350);
  await tap('visit-wait');
  await show('ready-exam.glucose_lab');
  assert.equal(await id('order-search').inputValue(), 'ЭКГ');
  assert.equal(await seen('done-exam.glucose_lab'), 0);
  await shot('filtered');
  await tap('ready-exam.glucose_lab');
  assert.match(await words('ready-sheet'), /Глюкоза 5,5/);
  await tap('ready-sheet-close');
  assert.equal(await id('order-search').inputValue(), 'ЭКГ');
  await id('order-search').fill('гликированный');
  await show('stamp-exam.hba1c');
  await tap('visit-wait');
  await show('ready-exam.hba1c');
  await wait(750);
  await promptInView(id('done-exam.hba1c').getByText('Новое'), 'last-assay');
  assert.equal(await id('order-search').inputValue(), 'гликированный');
  await shot('next-result');
}
async function chooseOne() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_onset'); await tap('exam-exam.ask_general');
  await tap('tab-card'); await tap('part-board');
  const add = p.locator('[data-testid^="likely-add-cond."]:visible');
  assert(await add.count() >= 2);
  const names = await add.evaluateAll(els => els.slice(0, 2).map(e => e.dataset.testid.slice('likely-add-'.length)));
  for (const name of names) await tap('likely-add-' + name);
  const clock = await words('visit-clock');
  await tap('visit-decide');
  await show('decision-row');
  await shot('two');
  const radio = p.locator('[role="radio"][aria-checked="true"]:visible');
  assert(await id('decision-to-plan').isDisabled());
  assert.equal(await radio.count(), 0);
  const chosen = async (key, tag) => {
    await tap(key);
    const text = await words('decision-to-plan');
    log.samples[tag] = { text, checked: await radio.count() };
    await shot(tag);
    assert.equal(await radio.count(), 1, 'за один диагноз отмечено больше одной строки');
    assert.equal(await id(key).getAttribute('aria-checked'), 'true');
    assert(text.includes((await id(key).innerText()).split('\n')[0].trim()));
    assert((await id(key).boundingBox()).height >= 48);
    return text;
  };
  const first = await chosen('row-' + names[0], 'first-choice');
  const second = await chosen('row-' + names[1], 'alternate');
  assert.notEqual(first, second);
  for (const name of names) {
    assert.equal(await seen('hint-' + name), 0);
    assert.equal(await seen('dx-' + name), 1);
    await tap('row-' + name + '-info'); await show('term-sheet'); await tap('term-sheet-close');
    assert.equal(await words('decision-to-plan'), second);
  }
  await tap('decision-to-plan');
  await tap('decision-change');
  assert.equal(await words('decision-to-plan'), second);
  assert.equal(await radio.count(), 1);
  assert.equal(await id('row-' + names[1]).getAttribute('aria-checked'), 'true');
  await shot('returned');
  const rest = p.locator('[role="radio"][data-testid^="dx-cond."]:visible').first();
  await chosen(await rest.getAttribute('data-testid'), 'other');
  log.samples.before = clock;
}
async function compareRoutes() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_onset'); await tap('likely-open');
  await tap('likely-ask-exam.ask_abdomen');
  const response = await words('likely-answer');
  assert.match(response, /Частого жидкого стула нет/);
  await shot('in-comparison');
  await tap('likely-sheet-close');
  const key = 'said-no-exam.ask_abdomen';
  const check = async (route) => {
    const short = await words(key);
    await shot(route);
    await tap('talk-compare');
    const recorded = await words('entry-main-exam.ask_abdomen');
    await id('entry-main-exam.ask_abdomen').evaluate(e => e.scrollIntoView({ block: 'center' }));
    await wait(340); await shot(route + '-history');
    await tap('talk-history-close');
    log.samples[route] = { response, short, recorded };
    assert.equal(short, response, route);
    assert.equal(recorded, response, route + ' в истории');
    assert.equal(await words(key), response);
  };
  await check('compared');
  await tap('exam-exam.ask_general');
  assert.equal(await words(key), response, 'после смены ведущей версии');
  await decide();
  await tap('daily-to-list'); await tap('daily-' + date);
  await tap('tab-order'); await order('hba1c', 'гликированный'); await tap('order-send');
  await tap('tab-ask'); await tap('exam-exam.ask_abdomen');
  await check('direct');
  await tap('visit-wait'); await decide();
  await tap('daily-replay'); await tap('exam-exam.ask_onset'); await tap('question-list');
  await id('question-search').fill('пищеварение');
  await tap('choose-exam.ask_abdomen');
  await check('searched');
  await tap('more-exam.ask_abdomen');
  await id('reply-search').fill('жидкого стула нет');
  assert.equal(await seen('detail-sym.diarrhea'), 1);
  await shot('in-details');
}
async function historyNotes() {
  await tap('menu-daily'); await tap('daily-' + date);
  for (const topic of ['onset', 'abdomen', 'complaints', 'chest_pain']) await tap('exam-exam.ask_' + topic);
  const original = await words('visit-clock');
  await tap('talk-compare');
  const short = await words('entry-exam.ask_chest_pain');
  const start = short.indexOf('Ответы расходятся.');
  assert(start >= 0);
  const quoted = short.slice(start, short.indexOf('при нагрузке нет') + 'при нагрузке нет'.length);
  await shot('closed');
  await tap('entry-toggle-exam.ask_chest_pain');
  const expanded = await words('entry-exam.ask_chest_pain');
  log.samples.history = { short, expanded };
  await shot('expanded');
  assert.equal(expanded.split('Боли за грудиной при нагрузке нет').length, 2, 'двойное отрицание');
  assert(expanded.includes(quoted), 'порядок первой части ответа поменялся');
  await tap('entry-toggle-exam.ask_chest_pain');
  assert.equal(short, await words('entry-exam.ask_chest_pain'));
  assert.equal(await words('entry-main-exam.ask_chest_pain'),
    short.slice(short.indexOf('Ответы расходятся.'), short.indexOf('Все уточнения ›')).trim());
  await tap('entry-toggle-exam.ask_abdomen');
  const body = await words('entry-exam.ask_abdomen');
  assert.match(body, /Частого жидкого стула нет/);
  assert.doesNotMatch(body, /32 «нет»|Чёрного дёгтеобразного стула/);
  await show('entry-exam.ask_abdomen-stool-toggle');
  await id('entry-exam.ask_abdomen-stool-toggle').evaluate(el => el.scrollIntoView({ block: 'center' }));
  await wait(310); await shot('digest-topics');
  await tap('entry-exam.ask_abdomen-stool-toggle');
  assert.match(await words('entry-exam.ask_abdomen-stool'), /Чёрного дёгтеобразного стула не было/);
  assert.equal((await words('entry-exam.ask_abdomen')).split('Частого жидкого стула нет').length, 2);
  await shot('digest-detail');
  await tap('talk-history-close');
  assert.equal(original, await words('visit-clock'));
  await tap('exam-exam.ask_general');
  await tap('more-exam.ask_general');
  const scrollTo = async key => {
    await id(key).evaluate(el => el.scrollIntoView({ block: 'center' }));
    await wait(320);
  };
  const q = 'reply-topic-sleep-toggle';
  const note = 'detail-sym.insomnia';
  assert.equal(await seen(note), 0);
  assert.match(await words('reply-subject'), /Жажды нет.*Вес не снижался.*Не поправлялся/);
  await scrollTo(q); await shot('extra');
  await tap(q);
  await show(note); await scrollTo(note); await shot('extra-open');
  await tap(note);
  await show('reply-help');
  await tap(note); await tap(q);
  assert.equal(await seen(note), 0);
  await id('reply-search').fill('ночами');
  await show(note); await shot('search');
  assert.equal(await seen(q), 0);
  await id('reply-search').fill('');
  assert.equal(await seen(note), 0);
  await tap('reply-sheet-close');
  await tap('talk-compare');
  const after = await words('entry-exam.ask_general');
  assert.match(after, /Жажды нет.*Вес не снижался.*Не поправлялся/);
  assert.doesNotMatch(after, /23 «нет»/);
  await tap('entry-toggle-exam.ask_general');
  await tap('entry-exam.ask_general-sleep-toggle');
  assert.equal((await words('entry-exam.ask_general')).split('Жажды нет').length, 2);
  await shot('reviewed');
  await tap('talk-history-close');
  assert.match(await words('visit-clock'), /08:12/);
}

// При перезапуске стенда новый чистый профиль может предложить другое имя.
// Проверяем обычную перезагрузку этой же страницы с сохранённым профилем.
async function identity(first, last) {
  const name = first + ' ' + last;
  const badge = async label => {
    await show('menu-badge');
    assert((await words('menu-badge')).includes(name), label + ' · имя в меню');
    await wait(760); await shot(label);
  };
  await badge('started');
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_general');
  const before = [await words('visit-clock'), await words('visit-complaints')];
  await p.reload(); await show('visit-clock');
  assert.deepEqual([await words('visit-clock'), await words('visit-complaints')], before);
  await shot('resumed');
  await decide();
  await tap('daily-to-list'); await show('daily-' + date); await wait(330);
  await shot('calendar');
  assert.equal(await seen('daily-exit'), 1, 'при холодном входе нужен выход в меню');
  await tap('daily-exit');
  await badge('returned');
  await p.reload();
  await badge('reopened');
  await tap('menu-badge');
  assert.equal(await words('profile-name'), name);
  await shot('profile');
  log.samples.profile = { sameName: true, sameVisit: true, reloads: 2 };
}

// Кнопки должны быть видны до прокрутки или попытки нажать с автопрокруткой.
async function findQuestion() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_onset'); await tap('exam-exam.ask_abdomen');
  await tap('tab-examine'); await tap('body-whole'); await tap('exam-exam.general_exam');
  await tap('tab-order'); await order('tsh', 'ттг'); await order('ft4', 'свободный'); await tap('order-send');
  await tap('tab-ask');
  assert.match(await words('visit-clock'), /08:18.*900/);
  const before = await captureVisit();
  await shot('short-questions');
  assert.equal(await seen('question-list'), 1, 'нет способа развернуть список');
  await promptInView(id('question-list'), 'entry');
  if (!large) await promptInView(id('more-exam.ask_abdomen'), 'on-return');
  const countFits = (list, top, bottom) => list.evaluateAll((els, edges) => els.filter(el => {
    const b = el.getBoundingClientRect();
    return b.height >= 47.9 && b.top >= edges[0] - 1 && b.bottom <= edges[1] + 1;
  }).length, [top, bottom]);
  const panel = await id('talk-questions').boundingBox();
  const shownBefore = await countFits(id('talk-questions').locator('[data-testid^="exam-exam."]'), panel.y, panel.y + panel.height);
  const open = async () => {
    await tap('question-list');
    await show('question-search');
    assert.match(await words('question-deadline'), /10:13/);
  };
  await open();
  const search = await id('question-search').boundingBox();
  const start = search.y + search.height;
  const end = (await id('question-picker-close').boundingBox()).y;
  const room = end - start;
  const expanded = await countFits(id('question-picker').locator('[data-testid^="choose-exam."]'), start, end);
  log.samples.space = { small: panel.height, room, shownBefore, expanded };
  assert(room > panel.height * 1.5 && expanded >= shownBefore + 2, 'лист не расширился ' + JSON.stringify(log.samples.space));
  await shot('all-questions');
  await id('question-search').fill('яяяяяя');
  await show('question-empty'); await wait(220);
  const clear = await id('question-clear').evaluate(el => {
    const rect = el.getBoundingClientRect();
    const card = el.closest('[data-testid="question-picker"]').getBoundingClientRect();
    const point = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
    return { x: rect.x, end: rect.right, limit: card.right, height: rect.height, width: rect.width,
      tap: el === point || el.contains(point) };
  });
  log.samples.clear = clear;
  await shot('empty');
  assert(clear.end <= clear.limit && clear.tap && clear.height >= 48 && clear.width >= 48,
    'кнопка очистки за пределами листа ' + JSON.stringify(clear));
  await tap('question-clear');
  assert.equal(await id('question-search').inputValue(), '');
  assert.equal(await seen('question-empty'), 0);
  await tap('question-picker-close');
  assert.deepEqual(await captureVisit(), before);
  await open();
  assert.equal(await id('question-search').inputValue(), '');
  await id('question-search').fill('жаж');
  const option = id('choose-exam.ask_general');
  await show('choose-exam.ask_general');
  assert.match(await words('choose-exam.ask_general'), /Как самочувствие.*2 мин/);
  await promptInView(option, 'option');
  await shot('found');
  if (process.argv.includes('--repeat-ask')) {
    const b = await option.boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    await p.touchscreen.tap(x, y);
    await p.touchscreen.tap(x, y);
    log.samples.secondTap = { x, y };
  } else await option.tap();
  await id('question-picker').waitFor({ state: 'hidden' });
  await show('more-exam.ask_general');
  await wait(950);
  await shot('answered');
  assert.equal(await seen('pending-times'), 0, 'повторное касание открыло расписание');
  assert.equal(await seen('talk-history'), 0);
  assert.equal(await seen('reply-sheet'), 0);
  const after = await captureVisit();
  assert.equal(before[0].replace(before[1], after[1]), after[0]); assert.equal(before[2], after[2]);
  assert.match(after[1], /08:20.*900/);
  assert.match(await words('visit-wait'), /113 мин/);
  assert.match(await words('more-exam.ask_general'), /Жажды нет.*Вес не снижался.*поправлялся/);
  await promptInView(id('said-no-exam.ask_general'), 'answer');
  await promptInView(id('more-exam.ask_general'), 'entire');
  await open();
  assert.equal(await seen('choose-exam.ask_general'), 0);
  await p.goBack();
  await id('question-picker').waitFor({ state: 'hidden' });
  assert.deepEqual(await captureVisit(), after);
}

async function labHelp() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order'); await order('tsh', 'ттг'); await order('ft4', 'свободный'); await tap('order-send');
  await tap('tab-ask'); await tap('exam-exam.ask_general');
  await tap('visit-wait');
  const time = await words('visit-clock');
  // При возврате из единственного результата в беседе полоса исчезает.
  // Проверяем позицию в листе и допустимую границу смещения при его расширении.
  const measure = () => id('pane-ask').evaluate(el => {
    const pane = el.getBoundingClientRect();
    const row = el.querySelector('[data-testid="more-exam.ask_general"]');
    const reply = row.getBoundingClientRect();
    return {
      text: row.innerText, offset: el.scrollTop, limit: el.scrollHeight - el.clientHeight,
      start: reply.top - pane.top + el.scrollTop, end: reply.bottom - pane.top + el.scrollTop,
      visible: Math.min(reply.bottom, pane.bottom) - Math.max(reply.top, pane.top),
    };
  });
  const position = await measure();
  await tap('ready-exam.tsh'); await show('ready-sheet'); await shot('thyroid');
  assert.match(await words('ready-sheet'), /ТТГ 2,24.*не выявлен/i);
  assert.match(await words('ready-sheet'), /щитовидную железу/);
  await tap('ready-sheet-close');
  assert.equal(await words('visit-clock'), time);
  assert.equal(await seen('ready-exam.tsh'), 0);
  const back = await measure();
  log.samples.returned = { position, back };
  assert.equal(back.text, position.text);
  assert(Math.abs(back.start - position.start) <= 1 && Math.abs(back.end - position.end) <= 1);
  assert(Math.abs(back.offset - Math.min(position.offset, back.limit)) <= 1, 'сдвиг после просмотра результата');
  assert(back.visible >= position.visible - 1 && back.visible > 0);
  await tap('visit-wait'); await tap('ready-exam.ft4');
  assert.match(await words('ready-sheet'), /Свободный Т4 11,4.*не выявлен/i);
  await p.goBack(); await id('ready-sheet').waitFor({ state: 'hidden' });
  await tap('tab-order'); await order('cbc', 'общий анализ крови'); await tap('order-send'); await tap('visit-wait');
  await tap('ready-exam.cbc');
  await shot('many');
  await tap('read-lab.wbc_high');
  assert.match(await words('ready-sheet'), /белые клетки крови/);
  await tap('read-lab.hb_low');
  assert.doesNotMatch(await words('ready-sheet'), /белые клетки крови/);
  assert.match(await words('ready-sheet'), /переносит кислород/);
  await wait(420); await shot('blood');
  await promptInView(id('read-lab.hb_low'), 'selected-value');
  await promptInView(id('meaning-lab.hb_low').getByText(/Признак.*Гемоглобин снижен/), 'selected-meaning');
  await tap('ready-sheet-close');
  await order('hba1c', 'гликированный'); await tap('order-send'); await tap('visit-wait');
  const done = await words('visit-clock');
  await tap('ready-exam.hba1c');
  const number = await words('ready-sheet');
  assert.match(number, /Гликированный гемоглобин 11,1 %.*6,5 % и выше.*три месяца/);
  assert.doesNotMatch(number, /не выявлен|Ваш диагноз|На самом деле/);
  await shot('marked');
  await tap('read-lab.hba1c_high');
  assert.doesNotMatch(await words('ready-sheet'), /три месяца/);
  await tap('read-lab.hba1c_high');
  assert.equal(await words('ready-sheet'), number);
  await tap('ready-sheet-close');
  assert.equal(await words('visit-clock'), done);
}

async function firstGrade() {
  const inspect = async (tag, overall, therapy) => {
    await show('visit-truth'); await wait(550);
    await shot(tag + '-top');
    assert.equal(await words('visit-overall'), overall);
    assert.equal(await seen('summary-overall'), 1, 'итог скрыт');
    assert((await words('summary-overall')).includes(overall));
    assert((await words('summary-treatment')).includes(therapy));
    for (const name of ['summary-overall', 'summary-treatment', 'day-options', 'summary-credit']) {
      await promptInView(id(name), tag + '-' + name);
    }
    assert.match(await words('summary-credit'), /C/);
    const session = await words('attempt-now');
    await tap('day-options', 950);
    assert.equal(await words('attempt-now'), session);
    await promptInView(id('attempt-now'), tag + '-results');
    await shot(tag + '-summary');
  };
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_onset'); await tap('exam-exam.ask_abdomen');
  await tap('tab-order'); await order('tsh', 'ттг'); await order('ft4', 'свободный'); await tap('order-send');
  await tap('tab-ask'); await tap('exam-exam.ask_general'); await tap('visit-wait'); await tap('visit-wait');
  await tap('visit-decide'); await tap('dx-cond.anemia_iron'); await tap('decision-to-plan');
  await tap('setting-home'); await id('tx-search').fill('желез'); await tap('tx-tx.iron_oral');
  await tap('visit-finish'); await inspect('first', 'C', 'D');
  await tap('daily-replay');
  await tap('tab-order'); await order('hba1c', 'гликированный'); await tap('order-send');
  await tap('tab-ask'); await tap('exam-exam.ask_general'); await tap('exam-exam.ask_urinary'); await tap('visit-wait');
  await tap('visit-decide'); await tap('dx-cond.diabetes2_new'); await tap('decision-to-plan');
  await tap('setting-home'); await tap('tx-tx.lifestyle'); await tap('tx-tx.metformin');
  await tap('visit-finish'); await inspect('repeat', 'A', 'A');
  assert.match(await words('attempt-now'), /95 мин.*500.*75 %/);
  assert.match(await words('visit-first-try'), /первая попытка: C/);
  assert.match(await words('attempt-then'), /C/);
  await tap('daily-to-list'); await show('daily-' + date);
  assert.match(await words('daily-' + date), /Сыгран: C/);
}

async function dialogue() {
  await tap('menu-daily'); await tap('daily-' + date); await show('visit-clock'); await wait(450);
  const visible = await id('talk-questions').evaluate(list => {
    const bounds = list.getBoundingClientRect();
    return [...list.querySelectorAll('[data-testid^="exam-exam."]')].filter(elem => {
      const r = elem.getBoundingClientRect();
      return r.height && r.top >= bounds.top && r.bottom <= bounds.bottom;
    }).length;
  });
  log.firstQuestions = visible;
  assert(visible >= (large ? 2 : 5), 'мало видимых вопросов ' + visible);
  await shot('arrival');
  await promptInView(id('talk-intro'), 'start');
  await arrival('exam-exam.ask_onset', 'more-exam.ask_onset', 'first-answer');
  const first = await words('more-exam.ask_onset');
  assert.match(first, /Развивалось постепенно/);
  assert.doesNotMatch(first, /кашл/i);
  await shot('onset');
  await tap('likely-open');
  if (await seen('likely-ask-exam.ask_abdomen')) {
    await tap('likely-ask-exam.ask_abdomen');
    await show('likely-answer');
    assert.match(await words('likely-sheet'), /Частого жидкого стула нет/);
    await shot('evidence');
    await tap('likely-sheet-close');
  } else {
    await tap('likely-sheet-close');
    await tap('exam-exam.ask_abdomen');
  }
  await tap('more-exam.ask_abdomen');
  const full = await words('reply-sheet');
  assert.match(full, /Частого жидкого стула нет/);
  assert.doesNotMatch(full, /Стул обычный|Жидкий стул с кровью 6 раз/);
  await shot('digestive');
  await tap('reply-sheet-close');
  await tap('exam-exam.ask_back');
  await tap('talk-compare');
  await show('talk-history');
  assert.doesNotMatch(await words('talk-history'), /поясничной области.*Спина не болит/);
  await tap('talk-history-close');
  await tap('tab-examine');
  await tap('body-whole');
  await arrival('exam-exam.general_exam', 'done-exam.general_exam', 'first-exam');
  assert.match(log.samples['first-exam'].text, /Общий осмотр/);
  await decide();
  await show('day-recap');
  await id('daily-replay').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await tap('goal-time'); await shot('goal');
  const time = await words('goal-target');
  await tap('daily-replay');
  await show('retry-objective');
  assert.equal(await words('retry-objective'), time);
  await shot('aim');
  await promptInView(id('retry-objective'), 'objective');
  await tap('tab-order');
  await order('hba1c', 'гликированный'); await order('glucose_lab', 'глюкоза крови натощак');
  await arrival('order-send', 'stamp-exam.glucose_lab', 'first-time');
  await shot('sent');
  await tap('tab-ask');
  await promptInView(id('retry-objective'), 'while-waiting');
  assert.match(await words('retry-objective'), /Прошло 10 мин/);
  await shot('while-waiting');
  await tap('exam-exam.ask_urinary');
  await tap('exam-exam.ask_general');
  const clock = await words('visit-clock');
  await tap('talk-compare');
  const talk = await words('talk-history');
  assert.match(talk, /часто и обильно/);
  assert.match(talk, /малыми порциями/);
  assert.doesNotMatch(talk, /Мочеиспускание не учащено|Мочится как обычно/);
  await shot('history');
  await tap('entry-toggle-exam.ask_urinary');
  await tap('talk-history-close');
  assert.equal(await words('visit-clock'), clock);
  await tap('visit-wait'); await tap('visit-wait');
  await decide();
  await tap('visit-path');
  const path = await words('visit-path-sheet');
  assert.match(path, /глюкоза крови натощак/i);
  assert.match(path, /11,1/);
  assert.match(path, /часто и обильно|мочи много|учащённое мочеиспускание|полиурия/i);
  assert.match(path, /Ослабило версию/);
  assert.match(path, /Усилило версию/);
  await id('path-step-3').evaluate(e => e.scrollIntoView({ block: 'start' }));
  await wait(330); await shot('tests');
  await tap('visit-path-sheet-close');
  await show('goal-result');
  await id('goal-result').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await shot('progress');
  assert.match(await words('goal-result'), /не достигнута|не засчитана/);
  await tap('grade-defensibility');
  assert.match(await words('grade-sheet'), /Глюкоза крови натощак/i);
  assert.match(await words('grade-sheet'), /Гликированный гемоглобин/);
  await shot('grade');
  await tap('grade-sheet-close');
  await tap('daily-to-list'); await show('daily-' + date);
}

async function review() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_onset');
  await tap('likely-open');
  await tap('likely-ask-exam.ask_abdomen');
  await show('likely-answer');
  if (carried) assert.match(await words('likely-sheet'), /ответы расходятся/);
  else assert.match(await words('likely-answer'), /Частого жидкого стула нет/);
  assert.doesNotMatch(await words('likely-sheet'), /не подтвердил|В этой партии признак/i);
  await shot('uncertain');
  await tap('likely-sheet-close');
  await tap('tab-examine'); await tap('body-belly'); await tap('exam-exam.abdomen_palpation');
  await tap('tab-order'); await tap('order-sec-lab');
  await tap('exam-exam.cbc'); await tap('exam-exam.crp');
  await tap('order-send', 1150);
  await show('stamp-exam.crp');
  await shot('two-stamps');
  assert.match(await words('visit-pending'), /08:53.*09:18/);
  const pane = await id('pane-order').boundingBox();
  const stamps = await Promise.all(['cbc', 'crp'].map(exam => id('stamp-exam.' + exam).boundingBox()));
  log.samples.stamps = { pane, stamps };
  if (!large) for (const item of stamps) assert(item.y >= pane.y && item.y + item.height <= pane.y + pane.height, 'штамп обрезан');
  await tap('visit-wait'); await tap('visit-wait');
  await tap('visit-decide'); await tap('dx-cond.gastroenteritis'); await tap('decision-to-plan');
  await show('edit-setting');
  for (const key of ['edit-setting', 'visit-finish']) {
    const box = await id(key).boundingBox();
    assert(box.height >= 48 && box.y >= 0 && box.y + box.height <= viewport.height + 1);
  }
  assert.match(await words('edit-setting'), /Дома.*Изменить/);
  await shot('start-plan');
  for (const key of ['ors', 'rest_fluids']) await tap('tx-tx.' + key);
  const checkPlan = async () => {
    for (const key of ['ors', 'rest_fluids']) assert.equal(await id('tx-tx.' + key).getAttribute('aria-checked'), 'true');
    assert.match(await words('visit-finish'), /2/);
  };
  await checkPlan();
  await tap('edit-setting'); await tap('where-sheet-close');
  assert.match(await words('edit-setting'), /Дома/);
  await tap('edit-setting');
  await shot('where');
  await tap('quick-setting-ward');
  await checkPlan();
  assert.match(await words('edit-setting'), /В стационар/);
  assert.equal(await id('setting-ward').getAttribute('aria-checked'), 'true');
  await shot('changed');
  await tap('visit-finish');
  await show('visit-truth');
  await shot('verdict');
  await tap('visit-path');
  const q = await words('path-step-2');
  if (carried) {
    assert.match(q, /19 → 2 %/);
    assert.match(q, /5 → 5 %/);
    assert.match(q, /Жидкий стул с кровью.*Ответ не подтвердился/);
  } else {
    assert.match(q, /21 → <1 %/);
    assert.match(q, /6 → 9 %/);
    assert.match(q, /Частого жидкого стула нет/);
  }
  await id('path-step-2').evaluate(e => e.scrollIntoView({ block: 'start' }));
  await wait(350); await shot('choice');
  if (carried) {
    await tap('view-replies');
    const replies = await words('review-replies');
    assert.match(replies, /Жидкий стул с кровью/);
    assert.match(replies, /Рвота/);
    assert.match(replies, /Живот вздут/);
    await shot('compare');
  }
  await tap('visit-path-sheet-close');
  if (carried) {
    assert.match(await words('visit-replies'), /Жидкий стул с кровью/);
    await show('prior-day');
    assert.equal(await seen('goal-diagnosis'), 0);
  } else {
    assert.equal(await seen('visit-replies'), 0);
    await tap('goal-diagnosis');
    assert.match(await words('review-version'), /Сахарный диабет/);
    assert.match(await words('review-next'), /Гликированный гемоглобин/);
    await shot('correct');
    await tap('proof-own');
    assert.match(await words('review-version'), /Острый гастроэнтерит/);
    assert.doesNotMatch(await words('review-next'), /Гликированный гемоглобин/);
    await shot('chosen');
    await tap('visit-path-sheet-close');
  }
  await tap('daily-replay');
  await tap('tab-order');
  await order('glucose_lab', 'глюкоза крови натощак'); await tap('order-send');
  await tap('tab-ask'); await tap('exam-exam.ask_general'); await tap('exam-exam.ask_urinary');
  await tap('tab-examine'); await tap('body-bedside'); await tap('exam-exam.glucometer');
  await tap('visit-wait');
  await tap('tab-order'); await order('hba1c', 'гликированный'); await tap('order-send');
  await tap('visit-wait');
  assert.match(await words('visit-clock'), /10:20.*700/);
  await decide();
  await show('day-recap');
  await tap('goal-support');
  await id('goal-evidence').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await wait(350); await shot('repeat');
  await tap('goal-evidence');
  assert.match(await words('review-score'), /14 %/);
  const timeline = await words('review-measures');
  assert.match(timeline, /Глюкометр.*5,5.*23 → 4 %.*Глюкоза крови натощак.*5,5.*4 → 1 %.*гемоглобин.*11,1.*1 → 14 %/);
  assert.match(await words('review-for'), /Гликированный гемоглобин/);
  assert.match(await words('review-against'), /Глюкоза крови.*Жажда/);
  assert.match(await words('review-done'), /гемоглобин.*учтён/);
  assert.match(await words('review-next'), /тест-полоска мочи/);
  await shot('measures');
  for (const key of ['for', 'next']) {
    await id('review-' + key).evaluate(e => e.scrollIntoView({ block: 'start' }));
    await wait(350); await shot(key);
  }
  await tap('visit-path-sheet-close');
  await tap('daily-to-list'); await show('daily-' + date);
  if (await seen('daily-exit')) await tap('daily-exit');
  else await p.goBack();
  await show('menu-briefing');
}

async function schedule() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_onset'); await tap('more-exam.ask_onset');
  const start = await words('reply-sheet');
  assert.match(start, /Развивалось постепенно/);
  if (carried) {
    assert(start.indexOf('Развивалось постепенно') < start.indexOf('Срок кашля'));
    assert.match(await words('reply-conflict'), /не влияет.*всего несколько дней.*четвёртую неделю/i);
  } else {
    assert.equal(await seen('reply-conflict'), 0);
    assert.match(start, /Кашля дольше недели не было/);
  }
  await shot('onset');
  await tap('reply-sheet-close');
  await tap('likely-open'); await shot('focus');
  await tap('likely-ask-exam.ask_complaints'); await tap('likely-sheet-close');
  await tap('talk-compare');
  if (carried) assert.match(await words('history-conflict'), /не учитываются.*всего несколько дней.*четвёртую неделю.*Кашля нет/);
  else assert.equal(await seen('history-conflict'), 0);
  await shot('clash'); await tap('talk-history-close');
  await tap('more-exam.ask_complaints');
  if (carried) assert.match(await words('reply-conflict'), /всего несколько дней.*четвёртую неделю.*Кашля нет/);
  else assert.match(await words('reply-sheet'), /Кашля нет/);
  await tap('reply-sheet-close'); await tap('exam-exam.ask_general');
  await tap('tab-examine'); await tap('body-bedside'); await tap('exam-exam.glucometer');
  await tap('tab-ask'); await tap('exam-exam.ask_abdomen');
  const before = await words('visit-clock');
  assert.match(before, /08:12.*50/);
  await tap('tab-order');
  await tap('order-sec-xray'); await tap('exam-exam.xray_chest');
  await tap('order-sec-lab'); await tap('exam-exam.cbc'); await tap('exam-exam.sputum_afb');
  const bill = await words('order-sum');
  assert.match(bill, /Отмечено 3 .*1 ?850/);
  assert.match(await words('order-free'), /08:37/);
  assert.match(await words('order-last'), /09:37/);
  await shot('before');
  await tap('order-timing');
  assert.match(await words('preview-first'), /08:47/);
  await shot('original');
  await tap('preview-first-exam.sputum_afb');
  assert.match(await words('preview-difference'), /позже на 5 мин.*раньше на 20 мин/);
  assert.match(await words('preview-free'), /08:37/);
  assert.match(await words('preview-first'), /08:52/);
  assert.match(await words('preview-last'), /09:17/);
  await promptInView(id('preview-difference'), 'new-timing');
  await promptInView(id('preview-apply'), 'apply');
  await shot('proposed');
  await tap('preview-sheet-close');
  assert.match(await words('order-last'), /09:37/);
  assert.equal(await words('visit-clock'), before);
  await tap('order-timing'); await tap('preview-first-exam.sputum_afb'); await tap('preview-apply');
  await tap('tab-card'); await tap('tab-order');
  assert.match(await words('order-last'), /09:17/);
  assert.equal(await words('order-sum'), bill);
  assert.equal(await words('visit-clock'), before);
  await shot('after'); await tap('order-send', 1150);
  await show('visit-pending'); await tap('visit-pending');
  assert.match(await words('pending-times'), /08:52.*09:17.*09:17/);
  await shot('ordered'); await tap('pending-times-close');
  assert.match(await words('visit-clock'), /08:37.*1 ?900/);
  const snapshot = await captureVisit();
  await p.reload(); await show('visit-pending');
  assert.deepEqual(await captureVisit(), snapshot);
  for (const [i, stamp] of ['08:52', '09:17'].entries()) {
    await tap('visit-wait', 1150);
    assert((await words('visit-clock')).includes(stamp), 'готовность ' + i);
  }
  assert.equal(await seen('visit-pending'), 0);
  await shot('final-time');
  await tap('visit-decide');
  // У справочной кнопки той же строки тот же префикс и суффикс -info.
  const items = p.locator('[data-testid^="hint-cond."]:not([data-testid$="-info"]):visible');
  assert(await items.count() >= 2, 'нужны разные версии');
  const [a, b] = [items.first(), items.nth(1)];
  assert(await id('decision-to-plan').isDisabled());
  for (const l of [a, b]) {
    assert.equal(await l.getAttribute('role'), 'radio');
    assert.equal(await l.getAttribute('aria-checked'), 'false');
    assert((await l.boundingBox()).height >= 48);
  }
  await shot('choices');
  await a.tap(); await wait(440);
  assert.equal(await a.getAttribute('aria-checked'), 'true');
  const first = await words('decision-to-plan');
  const target = (await b.innerText()).split('\n')[0].trim();
  await b.tap(); await wait(430);
  assert.equal(await a.getAttribute('aria-checked'), 'false');
  assert.equal(await b.getAttribute('aria-checked'), 'true');
  const next = await words('decision-to-plan');
  assert.notEqual(first, next); assert(next.includes(target));
  await shot('selected');
  await tap('decision-to-plan'); assert((await words('decision-diagnosis')).includes(target));
  await tap('decision-change'); assert.equal(await b.getAttribute('aria-checked'), 'true');
  assert.equal(await words('decision-to-plan'), next);
  await shot('retained');
}

// Две завершённые попытки 24.12. Начинаем с расспроса и с направления.
// Сверяем не только полную расшифровку, но и точные слова до её открытия.
async function topics() {
  // Нужные слова должны попадать в саму видимую часть ленты, а не только в разметку.
  const visibleWords = async (test, phrase, key) => {
    const sample = await id(test).evaluate((el, text) => {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let item;
      while ((item = walker.nextNode())) {
        const offset = item.textContent.indexOf(text);
        if (offset < 0) continue;
        const range = document.createRange();
        range.setStart(item, offset);
        range.setEnd(item, offset + text.length);
        const b = range.getBoundingClientRect();
        const pane = document.querySelector('[data-testid="pane-ask"]').getBoundingClientRect();
        return { first: b.top, last: b.bottom, top: pane.top, bottom: pane.bottom };
      }
    }, phrase);
    log.samples[key] = sample;
    assert(sample && sample.first >= sample.top - 1 && sample.last <= sample.bottom + 1,
      key + ' вне ленты ' + JSON.stringify(sample));
  };
  const compare = async topic => {
    await tap('likely-open');
    await tap('likely-ask-exam.ask_' + topic);
    await show('likely-answer');
    const answer = await words('likely-answer');
    if (topic === 'general') await shot('compared');
    await tap('likely-sheet-close');
    return answer;
  };
  const plan = async both => {
    await tap('visit-decide'); await tap('dx-cond.diabetes2_new'); await tap('decision-to-plan');
    await tap('setting-home'); await tap('tx-tx.lifestyle');
    if (both) await tap('tx-tx.metformin');
    await tap('visit-finish'); await show('day-recap');
    assert.equal(await words('visit-overall'), 'A');
  };
  const frame = async (test, name) => {
    await id(test).evaluate(e => e.scrollIntoView({ block: 'start' }));
    await wait(350); await shot(name);
  };
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_onset');
  await compare('abdomen');
  assert.match(await compare('complaints'), /Кашля нет.*Насморка нет.*Температура.*Одышка/);
  await tap('exam-exam.ask_chest_pain');
  const chest = await words('more-exam.ask_chest_pain');
  const pair = /Ответы расходятся.*втором пролёте.*Боли за грудиной при нагрузке нет/;
  assert.match(chest, pair);
  await shot('paired');
  await visibleWords('more-exam.ask_chest_pain', 'Ответы расходятся', 'alert');
  await visibleWords('more-exam.ask_chest_pain', 'при нагрузке нет', 'both');
  await tap('more-exam.ask_chest_pain');
  assert.match(await words('reply-subject'), pair);
  await shot('full');
  await tap('reply-sheet-close');
  await tap('tab-examine'); await tap('body-whole'); await tap('exam-exam.general_exam');
  const question = /Жажды нет.*Вес не снижался.*Не поправлялся/;
  const first = await compare('general');
  assert.match(first, question);
  await tap('tab-ask');
  assert.match(await words('more-exam.ask_general'), question);
  const clock = await words('visit-clock');
  await tap('talk-compare');
  assert.match(await words('entry-exam.ask_general'), question);
  assert.match(await words('entry-exam.ask_chest_pain'), pair);
  await shot('history'); await tap('talk-history-close');
  assert.equal(await words('visit-clock'), clock);
  await tap('tab-examine'); await tap('body-bedside'); await tap('exam-exam.glucometer');
  await tap('tab-order');
  await order('ft4', 'свободный'); await order('tsh', 'ттг'); await order('cbc', 'общий анализ крови');
  await tap('order-send');
  for (let i = 0; i < 3; i++) await tap('visit-wait');
  await tap('tab-examine');
  if (!await seen('exam-exam.vitals')) await tap('body-bedside');
  await tap('exam-exam.vitals');
  await tap('tab-order'); await order('ecg', 'экг'); await tap('order-send'); await tap('visit-wait');
  await compare('back');
  await plan(false);
  const prior = await words('attempt-now');
  assert.match(prior, /175 мин.*1 700.*C · 43 %/);
  assert.equal(await seen('goal-previous'), 0);
  const target = await words('goal-target');
  assert.match(target, /выше 43 %/);
  await tap('daily-replay'); await show('retry-objective');
  assert.equal(await words('retry-objective'), target);
  await tap('tab-order'); await order('hba1c', 'гликированный'); await tap('order-send');
  await tap('tab-ask'); await tap('exam-exam.ask_general');
  const prompt = await words('more-exam.ask_general');
  assert.match(prompt, question);
  await shot('direct');
  await visibleWords('more-exam.ask_general', 'Жажды нет', 'thirst');
  await visibleWords('more-exam.ask_general', 'Не поправлялся', 'weight');
  assert.equal(await words('said-no-exam.ask_general'), 'Жажды нет. Вес не снижался. Не поправлялся');
  await tap('more-exam.ask_general'); assert.match(await words('reply-subject'), question);
  await tap('reply-sheet-close'); await tap('visit-wait');
  await plan(true);
  const now = await words('attempt-now');
  assert.match(now, /95 мин.*500.*B · 74 %/);
  assert.match(await words('goal-previous'), /выше 43 %/);
  assert.equal(await words('goal-result'), 'Цель достигнута');
  assert.match(await words('goal-next'), /следующей попытки/);
  assert.match(await words('goal-target'), /A.*75 %/);
  assert.equal(await seen('goal-grade-choice'), 0);
  assert.equal(await seen('goal-more-choice'), 0);
  assert.match(await words('goal-grade'), /Для A нужно набрать 75 %/);
  await frame('day-recap', 'recap');
  await tap('goal-time');
  assert.match(await words('goal-previous'), /выше 43 %/);
  assert.match(await words('goal-target'), /95 мин/);
  await tap('goal-support'); await frame('goal-previous', 'previous');
  await tap('grade-defensibility');
  const explanation = await words('grade-sheet');
  assert.match(explanation, /74 %.*Для A нужно набрать 75 %/);
  assert.doesNotMatch(explanation, /Виртуальный врач.*90 %/);
  await shot('grade');
  await frame('grade-reference', 'example-link');
  await tap('grade-reference');
  const path = await words('grade-example');
  assert.match(path, /Сахарный диабет.*184 мин.*1 000/);
  assert.match(await words('grade-exam-0'), /Хронические болезни/);
  await shot('example');
  await tap('grade-sheet-close');
  assert.equal(await words('grade-sheet'), explanation);
  await tap('grade-sheet-close');
  assert.equal(await words('attempt-now'), now);
  log.samples.twoAttempts = { chest, first, prompt, prior, now, path };
}

// Один пациент, одинаковые вопросы, но во второй попытке уже отправлены анализы.
async function sameDay() {
  await tap('menu-daily'); await tap('daily-' + date);
  const readQuestions = async (round) => {
    const text = [];
    for (const k of ['onset', 'complaints', 'general', 'back']) {
      await tap('exam-exam.ask_' + k);
      await tap('more-exam.ask_' + k);
      text.push(await words('reply-sheet'));
      if (k === 'onset' || k === 'complaints') {
        assert.equal(await seen('reply-conflict'), 0);
        await shot(round + '-' + k);
      }
      if (k === 'general') {
        await id('reply-search').fill('жаж');
        await wait(280);
        assert.match(await words('reply-sheet'), /Жажды нет/i);
        assert.doesNotMatch(await words('reply-sheet'), /Голова|головокруж/i);
        await shot(round + '-find');
        await id('reply-search').fill('яяяббб');
        assert.match(await words('reply-sheet'), /такого слова нет/);
        await id('reply-search').fill('');
        assert.equal(await words('reply-sheet'), text.at(-1));
      }
      await tap('reply-sheet-close');
    }
    return text;
  };
  const first = await readQuestions('before');
  await tap('visit-decide'); await tap('dx-cond.gastritis_hp');
  await tap('decision-to-plan');
  await tap('visit-finish'); await show('visit-truth');
  await show('goal-diagnosis');
  assert.match(await words('visit-truth'), /Сахарный диабет/);
  const grade = await words('visit-overall');
  await id('goal-diagnosis').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await wait(310); await shot('goal');
  await tap('goal-diagnosis');
  assert.match(await words('review-version'), /Сахарный диабет/);
  assert.match(await words('review-next'), /Гликированный гемоглобин/);
  const truth = await words('review-score');
  await shot('right-proof');
  await tap('proof-own');
  assert.match(await words('review-version'), /гастрит/i);
  assert.match(await words('review-next'), /Антиген H\. pylori.*ЭГДС/);
  assert.doesNotMatch(await words('review-next'), /Гликированный гемоглобин/);
  assert.notEqual(await words('review-score'), truth);
  await shot('own-proof');
  await tap('proof-correct'); assert.equal(await words('review-score'), truth);
  await tap('visit-path-sheet-close');
  await tap('daily-replay');
  await tap('tab-order');
  await order('hba1c', 'гликированный');
  await order('glucose_lab', 'глюкоза крови натощак');
  await tap('order-send');
  await tap('tab-ask');
  const second = await readQuestions('after');
  assert.deepEqual(second, first, 'реплики изменились после двух назначений');
  log.sameQuestions = first.length;
  await tap('visit-wait', 800);
  await show('ready-exam.glucose_lab');
  const before = await words('visit-clock');
  assert.match(before, /08:50.*650/);
  assert.match(await words('visit-pending'), /09:35.*Гликированный гемоглобин/);
  await promptInView(id('pending-name'), 'lab-title');
  assert(await id('pending-name').evaluate(e => e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1));
  const answer = await id('pane-ask').boundingBox();
  log.samples.chat = answer;
  assert(answer.height >= 64, 'при двух результатах нет места для реплики');
  await shot('wait');
  if (large) {
    await tap('visit-complaints');
    assert.match(await words('complaint-identity'), /Волков Дмитрий/);
    assert.match(await words('visit-job'), /Лесник/);
    await tap('complaints-sheet-close');
  }
  await tap('ready-exam.glucose_lab');
  assert.match(await words('ready-sheet'), /Глюкоза 5,5 ммоль/);
  assert.doesNotMatch(await words('ready-sheet'), /13,9|35 ммоль/);
  await shot('number');
  await tap('thresholds-sheet-exam.glucose_lab');
  assert.match(await words('values-sheet-exam.glucose_lab'), /13,9.*35 ммоль/);
  await shot('thresholds');
  await tap('thresholds-sheet-exam.glucose_lab');
  await tap('ready-sheet-close');
  assert.equal(await words('visit-clock'), before);
  await tap('visit-wait', 800);
  await decide();
  assert.match(await words('visit-first-try'), new RegExp('первая попытка: ' + grade));
  assert.match(await words('visit-verdict'), /верно/i);
  await id('attempt-now').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await wait(340); await shot('result');
  await tap('daily-to-list');
  assert((await words('daily-' + date)).includes('Сыгран: ' + grade));
}

async function clarify() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_onset');
  await tap('likely-open'); await tap('likely-ask-exam.ask_complaints');
  assert.match(await words('likely-unclear'), /отрицает кашель.*не учитываются/);
  await tap('likely-proof');
  const same = await words('likely-conflict');
  assert.match(same, /Когда и как всё началось.*всего несколько дней.*четвёртую неделю.*Кашель, насморк.*Кашля нет/);
  assert.match(same, /одно значение/);
  await shot('one');
  await tap('likely-sheet-close');
  await tap('tab-examine'); await tap('body-whole'); await tap('exam-exam.general_exam');
  await tap('likely-open'); await tap('likely-ask-exam.ask_abdomen'); await tap('likely-sheet-close');
  // На маленьком экране прежний лист осмотра занимает всё свободное место.
  // Закрываем его видимой кнопкой, как при выборе другой области тела.
  await tap('tab-examine'); await tap('body-close');
  await tap('body-belly'); await tap('exam-exam.abdomen_palpation');
  await tap('tab-order'); await order('us_abdomen', 'УЗИ брюшной');
  await tap('order-send');
  await tap('tab-ask'); await tap('exam-exam.ask_general');
  await tap('tab-examine'); await tap('body-close'); await tap('body-bedside'); await tap('exam-exam.glucometer');
  await tap('visit-wait', 800);
  assert.match(await words('visit-clock'), /08:39.*1 ?350/);
  await shot('notice');
  await tap('ready-exam.us_abdomen', 1100);
  assert.match(await words('viewer'), /УЗИ брюшной полости/);
  await shot('image'); await tap('viewer-close');
  assert.match(await words('body-panel'), /Глюкометр/);
  await tap('likely-open'); await tap('likely-ask-exam.ask_urinary'); await tap('likely-sheet-close');
  await tap('exam-exam.ask_back'); await tap('more-exam.ask_back');
  const mixed = await words('reply-conflict');
  assert.match(mixed, /Общий признак.*отдельно.*учитываются оба ответа/);
  assert.match(mixed, /Общий вопрос.*нижней части спины · нет.*Уточнение.*Боль в поясничной области с обеих сторон/i);
  assert.match(mixed, /своя точность/);
  assert.doesNotMatch(mixed, /этой партии|спорные фразы не учитываются/i);
  await shot('both');
  await tap('reply-sheet-close'); await tap('talk-compare');
  const button = p.locator('[data-testid^="history-"][data-testid$="-proof"]:visible').first();
  await button.tap(); await wait(470);
  assert.match(await words('talk-history'), /своя точность/);
  await shot('evidence'); await tap('talk-history-close');
  assert.match(await words('visit-clock'), /08:43.*1 ?350/);
}

async function reading() {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('exam-exam.ask_general');
  await tap('tab-order'); await tap('order-sec-lab');
  await tap('exam-exam.hba1c'); await tap('exam-exam.glucose_lab');
  await tap('order-send', 1250);
  await show('stamp-exam.hba1c');
  const panel = id('pane-order');
  const follow = async (exam, name, action) => {
    const timer = await panel.evaluateHandle((node, exam) => {
      const data = { active: true, samples: [] };
      let start;
      const watch = time => {
        if (!data.active) return;
        const line = node.querySelector('[data-testid="done-exam.' + exam + '"]');
        if (line?.innerText.includes('Новое')) {
          start ??= time;
          const p = node.getBoundingClientRect();
          const r = line.getBoundingClientRect();
          data.samples.push([Math.round(time - start), r.top, r.bottom, p.top, p.bottom, node.scrollTop]);
        }
        requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
      return data;
    }, exam);
    await id(action).tap();
    await id('done-exam.' + exam).getByText('Новое', { exact: true }).waitFor({ state: 'visible' });
    await shot(name + '-first'); await wait(1300); await shot(name + '-last');
    const samples = await timer.evaluate(o => { o.active = false; return o.samples; });
    await timer.dispose();
    log.samples[name] = samples;
    assert(samples.length > 1);
    return samples;
  };
  // Результат скрыт. Возврат должен показать его автоматически.
  await panel.evaluate(el => el.scrollTo(0, 0));
  await wait(450);
  const jump = await follow('glucose_lab', 'hidden', 'visit-wait');
  const [, top, bottom, pt, pb] = jump.at(-1);
  assert(top >= pt - 1 && top < pb - 32 && bottom > pt + 32, 'скрытый результат не показан');
  // Второй штамп уже виден. Оставляем его у верхнего края, как у игрока.
  await panel.evaluate(el => {
    const r = el.querySelector('[data-testid="done-exam.hba1c"]').getBoundingClientRect();
    el.scrollTop += r.top - el.getBoundingClientRect().top - 30;
  });
  await wait(450);
  const stayed = await follow('hba1c', 'reading', 'visit-wait');
  const [, t, b, start, end] = stayed[0];
  assert(t >= start - 1 && b <= end + 1, 'в начале строка должна быть видна');
  const offset = stayed.map(row => row[1]);
  const movement = Math.max(...offset) - Math.min(...offset);
  log.readingMotion = movement;
  assert(movement <= 1, 'движение видимой строки ' + movement);
  const time = await words('visit-clock');
  await tap('ready-exam.hba1c');
  assert.match(await words('ready-sheet'), /Гликированный гемоглобин.*11,1/);
  await shot('report'); await tap('ready-sheet-close');
  assert.equal(await words('visit-clock'), time);
  await tap('meanwhile-close'); assert.equal(await seen('ready-exam.hba1c'), 0);
  // Переход из вкладки осмотра к пришедшему снимку и назад.
  await order('us_abdomen', 'УЗИ брюшной');
  await tap('order-send'); await tap('tab-examine');
  await tap('body-bedside'); await tap('exam-exam.glucometer');
  await tap('visit-wait', 1050);
  await show('ready-exam.us_abdomen'); await shot('notification');
  const original = [await words('visit-clock'), await words('body-panel')];
  const position = await id('done-exam.glucometer').boundingBox();
  await id('ready-exam.us_abdomen').tap();
  await show('viewer-close'); await wait(1200);
  assert.match(await words('viewer'), /УЗИ брюшной полости/);
  await shot('open');
  await p.goBack({ timeout: 12000 });
  await id('viewer-close').waitFor({ state: 'hidden' });
  await wait(640); await shot('return');
  assert.deepEqual([await words('visit-clock'), await words('body-panel')], original);
  const restored = await id('done-exam.glucometer').boundingBox();
  assert(Math.abs(restored.y - position.y) <= 1, 'потеряно место осмотра');
  await tap('ready-exam.us_abdomen'); await tap('viewer-close');
  await tap('meanwhile-close');
  assert.equal(await seen('ready-exam.us_abdomen'), 0);
  assert.equal(await words('visit-clock'), original[0]);
}

async function calendar() {
  await tap('menu-daily'); await tap('daily-' + date);
  await show('visit-clock');
  await tap('exam-exam.ask_onset');
  await show('done-exam.ask_onset');
  await tap('more-exam.ask_onset');
  const text = await words('reply-sheet');
  assert.match(text, /Кашля дольше недели не было/);
  assert.equal(await seen('reply-conflict'), 0);
  assert.doesNotMatch(await words('reply-cough'), /четвёртую неделю|всего несколько дней|Кашля нет/);
  assert.doesNotMatch(text, /Кашля нет/);
  await shot('duration'); await tap('reply-sheet-close');
  await tap('tab-order');
  await order('hba1c', 'гликированный'); await order('glucose_lab', 'глюкоза крови натощак');
  await tap('order-send', 850); await show('visit-pending');
  const before = await captureVisit();
  assert.match(before[0], /Волков Дмитрий/);
  assert.match(before[1], /08:12.*650/);
  assert.match(before[2], /08:52.*09:37/);
  assert.match(await words('visit-wait'), /40 мин/);
  await shot('before');
  await p.reload(); await show('visit-pending');
  assert.deepEqual(await captureVisit(), before);
  assert.equal((await p.evaluate(() => window.visibleTitles)).every(t => t.startsWith('Волков Дмитрий')), true);
  await show('daily-exit');
  await wait(650);
  await shot('restored');
  await tap('visit-pending');
  assert.match(await words('pending-times'), /08:52.*Глюкоза.*09:37.*Гликированный/);
  await shot('ordered');
  await tap('pending-times-close');
  assert.equal(await words('visit-clock'), before[1]);
  await tap('visit-wait');
  assert.match(await words('visit-clock'), /08:52/);
  assert.match(await words('visit-wait'), /45 мин/);
  await tap('visit-wait');
  assert.match(await words('visit-clock'), /09:37/);
  assert.equal(await seen('visit-pending'), 0);
  await tap('tab-ask'); await tap('exam-exam.ask_complaints');
  assert.equal(await seen('unclear-exam.ask_complaints'), 0);
  await shot('conversation'); await board();
  await decide(); await show('day-recap');
  const first = await words('attempt-now');
  await id('day-recap').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await shot('attempt');
  const grade = await words('visit-overall');
  await tap('grade-overall');
  assert.match(await words('grade-sheet'), /из 27 баллов/);
  assert.doesNotMatch(await words('grade-sheet'), /Практикант/);
  await shot('math'); await tap('grade-sheet-close');
  await tap('daily-replay');
  await show('visit-clock');
  assert.match(await words('visit-clock'), /08:00.*0 мин/);
  assert.equal(await seen('visit-pending'), 0);
  await tap('tab-ask');
  await tap('exam-exam.ask_complaints');
  await tap('exam-exam.ask_onset');
  await tap('tab-order'); await order('xray_chest', 'рентгенография');
  await tap('order-send'); await tap('visit-wait', 1200);
  await tap('tab-card');
  await tap('result-open', 700);
  await show('viewer-close');
  await shot('full');
  const url = p.url();
  const time = await words('visit-clock');
  await p.goBack({ timeout: 10000 });
  await id('viewer-close').waitFor({ state: 'hidden' });
  assert.equal(p.url(), url);
  assert.equal(await words('visit-clock'), time);
  await wait(650);
  await shot('after-back');
  await tap('result-open'); await tap('viewer-close');
  assert.equal(p.url(), url);
  await decide();
  await id('day-recap').evaluate(e => e.scrollIntoView({ block: 'center' }));
  assert.match(await words('visit-first-try'), new RegExp('первая попытка: ' + grade));
  assert.equal((await words('attempt-then')).replace('Прошлая', 'Сейчас'), first);
  assert.notEqual(await words('attempt-now'), first);
  await shot('compare');
  await tap('daily-to-list'); await show('daily-' + date);
  assert.match(await words('daily-' + date), new RegExp('Сыгран: ' + grade));
  // Посторонняя, пропущенная или просроченная дата не даёт доступа к чужой карте.
  for (const page of ['daily/patient', 'daily/patient?day=2026-10-10', 'daily/decision?day=bad', 'daily/outcome?day=' + date]) {
    await p.goto(origin + page); await show('daily-' + date);
    assert.equal(await seen('visit-clock'), 0);
    await show('daily-exit');
  }
  await tap('daily-exit'); await show('menu-briefing');
}
// Используем настоящий холст и экран. Ни задержка, ни появление рамки не означают готовность.
async function firstPaint(name, trigger) {
  await p.evaluate(() => {
    const rows = [];
    const lookup = id => document.querySelector('[data-testid="' + id + '"]');
    const lock = elem => !!elem && (elem.disabled || elem.getAttribute('aria-disabled') === 'true');
    const observer = new MutationObserver(() => {
      if (!lookup('film-field')) return;
      const state = lookup('film-failed') ? 'failed' : lookup('film-loading') ? 'loading' : lookup('film-ready') ? 'ready' : 'empty';
      const value = [state, lock(lookup('film-check')), lock(lookup('film-show'))];
      if (JSON.stringify(value) !== JSON.stringify(rows.at(-1))) rows.push(value);
      if (state === 'ready' || state === 'failed' || state === 'empty') observer.disconnect();
    });
    window.exposure = rows;
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
  });
  await id(trigger).tap();
  await show('film-field');
  await shot(name + '-enter');
  await p.waitForFunction(() => ['ready', 'failed', 'empty'].includes(window.exposure.at(-1)?.[0]));
  const states = await p.evaluate(() => window.exposure);
  log.samples[name] = states;
  assert(states.length >= 2, JSON.stringify(states));
  assert(states.slice(0, -1).every(([phase, check, skip]) => phase === 'loading' && check && skip), 'ответ доступен до рисунка');
  assert.deepEqual(states.at(-1), ['ready', true, false]);
  await show('film-ready');
  await shot(name + '-image');
  const png = await id('viewer-picture').screenshot({ type: 'png' });
  const contrast = await p.evaluate(async data => {
    const img = new Image();
    img.src = data;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 24;
    const context = canvas.getContext('2d');
    context.drawImage(img, 0, 0, 24, 24);
    const row = context.getImageData(0, 8, 24, 8).data.filter((_, i) => i % 4 === 1);
    return Math.max(...row) - Math.min(...row);
  }, 'data:image/png;base64,' + png.toString('base64'));
  log.samples[name + '-contrast'] = contrast;
  assert(contrast > 32, 'рисунок не виден');
}
// Одной геометрии недостаточно. Сопоставляем точки обводки с цветом
// пикселей сохранённого кадра браузера, включая положение после зума.
async function visibleInk(name, contour = false) {
  const uri = 'data:image/png;base64,' + readFileSync(join(out, name + '.png')).toString('base64');
  const sample = await id('viewer-picture').locator('svg').evaluate(async (svg, { uri, contour }) => {
    const img = new Image();
    img.src = uri;
    await img.decode();
    const temp = document.createElement('canvas');
    temp.width = img.width;
    temp.height = img.height;
    const ctx = temp.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0);
    const pixels = ctx.getImageData(0, 0, img.width, img.height).data;
    const testStroke = shape => {
      const ink = getComputedStyle(shape).stroke;
      ctx.fillStyle = ink;
      ctx.fillRect(0, 0, 1, 1);
      const expected = ctx.getImageData(0, 0, 1, 1).data;
      const matrix = shape.getScreenCTM();
      const length = shape.getTotalLength();
      let hits = 0;
      for (let i = 0; i < 32; i++) {
        const point = shape.getPointAtLength(length * (i + 0.5) / 32).matrixTransform(matrix);
        let delta = 255;
        for (let x = Math.floor(point.x) - 1; x <= Math.floor(point.x) + 1; x++) {
          for (let y = Math.floor(point.y) - 1; y <= Math.floor(point.y) + 1; y++) {
            if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
            const index = 4 * (y * img.width + x);
            delta = Math.min(delta, Math.max(...[0, 1, 2].map(c => Math.abs(pixels[index + c] - expected[c]))));
          }
        }
        if (delta < 26) hits++;
      }
      return { ink, hits };
    };
    const circle = svg.querySelectorAll('circle[stroke]')[1];
    const area = circle.getBoundingClientRect();
    const outlines = [...svg.querySelectorAll('polygon')].filter((_, i) => i % 2 === 1);
    return {
      x: area.x + area.width / 2, y: area.y + area.height / 2, diameter: area.width,
      ring: testStroke(circle), contours: contour ? outlines.map(testStroke) : [],
    };
  }, { uri, contour });
  log.samples['ink-' + name] = sample;
  assert(sample.ring.hits >= 24, name + ' · кольцо скрыто ' + JSON.stringify(sample));
  if (contour) assert(sample.contours.length > 0 && sample.contours.every(s => s.hits >= 20),
    name + ' · контур скрыт ' + JSON.stringify(sample));
  return sample;
}

async function exposure() {
  await tap('menu-briefing'); await tap('interview-topic-0'); await tap('interview-guess-1');
  await firstPaint('first-film', 'interview-next');
  const box = await id('viewer-picture').boundingBox();
  const ink = id('viewer-picture').locator('svg').first();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await p.touchscreen.tap(x, box.y + 8);
  await p.waitForFunction(() => document.querySelector('[data-testid="film-hint"]')?.innerText.includes('самого снимка'));
  assert(await id('film-check').isDisabled(), 'касание поля поставило метку');
  assert.equal(await ink.locator('circle').count(), 0);
  await shot('margin');
  const tops = [box.y, (await id('viewer-picture').boundingBox()).y];
  log.samples.fieldTop = tops;
  assert(Math.abs(tops[1] - tops[0]) <= 1, 'касание поля сдвинуло снимок ' + tops.join(' → '));
  const widths = [(await ink.boundingBox()).width];
  for (const stage of ['zoom', 'fit']) {
    await p.touchscreen.tap(x, y);
    await p.touchscreen.tap(x, y);
    await wait(680);
    widths.push((await ink.boundingBox()).width);
    assert.equal(await ink.locator('circle').count(), 0, 'двойное касание поставило метку');
    assert(await id('film-check').isDisabled());
    await shot(stage);
  }
  log.samples.zoom = widths;
  // Размер SVG меняется раньше, чем тяжёлый холст может успеть перерисоваться.
  // Сверяем пиксели самого изображения в тех же трёх сохранённых кадрах.
  const shots = ['margin', 'zoom', 'fit'].map(stage =>
    'data:image/png;base64,' + readFileSync(join(out, stage + '.png')).toString('base64'));
  const scaleCheck = await p.evaluate(async ({ shots, box }) => {
    // Читаем кадр в исходном разрешении, без масштабирования фильтрами GPU.
    const read = async url => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      return ctx.getImageData(0, 0, c.width, c.height);
    };
    const sample = (image, scale = 1) => Array.from({ length: 1600 }, (_, i) => {
      const sx = (i % 40 + 0.5) / 40;
      const sy = (Math.floor(i / 40) + 0.5) / 40;
      const x = Math.floor(box.x + box.width * (0.5 + (sx - 0.5) / scale));
      const y = Math.floor(box.y + box.height * (0.5 + (sy - 0.5) / scale));
      return image.data[(y * image.width + x) * 4 + 1];
    });
    const difference = (a, b) => a.reduce((sum, x, i) => sum + Math.abs(x - b[i]), 0) / a.length;
    const [before, during, after] = await Promise.all(shots.map(read));
    const start = sample(before);
    const expected = sample(before, 2.5);
    const zoom = sample(during);
    const fit = sample(after);
    return { moved: difference(start, zoom), projected: difference(expected, zoom), restored: difference(start, fit) };
  }, { shots, box });
  log.samples.picture = scaleCheck;
  assert(scaleCheck.moved > 14 && scaleCheck.projected < 12 && scaleCheck.restored < 3,
    'изменился только указатель или снимок отстаёт ' + JSON.stringify(scaleCheck));
  assert(widths[1] > widths[0] * 2 && Math.abs(widths[2] - widths[0]) < 1, 'масштаб ' + widths.join(' → '));
  for (const delta of [-0.2, 0.12]) {
    await p.touchscreen.tap(x + box.width * delta, y);
    await wait(680);
    assert.equal(await ink.locator('circle').count(), 3);
    assert(!await id('film-check').isDisabled());
    tops.push((await id('viewer-picture').boundingBox()).y);
  }
  assert(Math.max(...tops) - Math.min(...tops) <= 1, 'постановка метки сдвинула снимок ' + tops.join(' → '));
  await shot('fixed-pin');
  const pin = await visibleInk('fixed-pin');
  assert(Math.abs(pin.x - x - box.width * 0.12) <= 2 && Math.abs(pin.y - y) <= 2);
  for (const [key, factor] of [['pin-zoom', 2.5], ['pin-fit', 1]]) {
    await p.touchscreen.tap(x, y); await p.touchscreen.tap(x, y); await wait(710);
    await shot(key);
    const moved = await visibleInk(key);
    assert(Math.abs(moved.x - x - (pin.x - x) * factor) < 2 && Math.abs(moved.y - y - (pin.y - y) * factor) < 2);
    assert(Math.abs(moved.diameter - pin.diameter * factor) < 2);
  }
  await tap('film-show'); await tap('film-next');
  for (const pos of [0, 1, 2]) await tap('lab-' + pos);
  await tap('lab-check'); await tap('lab-next');
  await firstPaint('second-film', 'briefing-again');
  assert.equal(await seen('film-next'), 0);
  const back = await id('viewer-picture').boundingBox();
  const bx = back.x + back.width / 2 + 80 * back.height / 333;
  const by = back.y + back.height / 2 + 20 * back.height / 333;
  await p.touchscreen.tap(bx, by); await wait(740);
  assert(!await id('film-check').isDisabled(), 'второе задание не поставило метку');
  await shot('chest');
  const before = await visibleInk('chest');
  assert(Math.abs(before.x - bx) <= 2 && Math.abs(before.y - by) <= 2);
  await p.reload(); await show('film-ready');
  await shot('chest-return');
  const returned = await visibleInk('chest-return');
  assert(Math.abs(returned.x - before.x) <= 1 && Math.abs(returned.y - before.y) <= 1);
  await tap('film-check'); await show('film-next');
  assert.equal(await seen('film-retry'), 0, 'проверяем попадание на втором снимке');
  await shot('chest-checked');
  const both = await visibleInk('chest-checked', true);
  assert(both.contours.length >= 2, 'на втором снимке должны быть видны оба контура');
}

async function film() {
  await tap('menu-briefing'); await tap('interview-topic-0'); await tap('interview-guess-1'); await tap('interview-next');
  await show('viewer-picture'); await show('film-ready');
  const area = id('film-field');
  const canvas = await area.locator('canvas').first().elementHandle();
  assert(canvas);
  const place = async (x, y) => {
    const r = await area.boundingBox();
    await p.touchscreen.tap(r.x + x * r.width, r.y + r.height / 2 + y * r.width * 0.62);
    await wait(650);
  };
  const check = async (name, action) => {
    const start = Date.now();
    const times = [];
    await id(action).tap();
    for (const suffix of ['a', 'b', 'c']) {
      const t0 = Date.now();
      await shot(name + '-' + suffix);
      if (name !== 'again') {
        const overlay = await area.locator('svg').evaluate(svg => [svg.querySelectorAll('polygon').length, svg.querySelectorAll('circle').length]);
        assert(overlay[0] >= 2 && overlay[1] === 2, 'контур и метка должны выводиться вместе');
        if (suffix === 'c') await visibleInk(name + '-' + suffix, true);
      }
      assert(await canvas.evaluate(n => n.isConnected), 'холст сменился ' + name);
      times.push([t0 - start, Date.now() - start]);
      await wait(80);
    }
    log.samples[name] = times;
    assert(await area.locator('canvas').first().evaluate((c, old) => c === old, canvas));
  };
  // Проверка и подсказка относятся к одной видимой точке, даже когда
  // распознаётся двойное касание. Подсмотреть ответ в этот момент нельзя.
  const marks = await area.locator('svg').evaluateHandle(svg => {
    const samples = [];
    const read = () => {
      const circles = [...svg.querySelectorAll('circle')];
      const c = circles[0];
      const disabled = document.querySelector('[data-testid="film-show"]')?.getAttribute('aria-disabled');
      const button = document.querySelector('[data-testid="film-check"]');
      const hint = document.querySelector('[data-testid="film-hint"]');
      samples.push([circles.length, disabled, c && Number(c.getAttribute('cx')), c && Number(c.getAttribute('cy')),
        button?.getAttribute('aria-disabled'), hint?.textContent]);
    };
    const observer = new MutationObserver(read);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['cx', 'cy', 'aria-disabled'] });
    return { samples, observer };
  });
  await place(0.38, 0.07);
  await place(0.24, 0);
  const preview = await marks.evaluate(({ samples, observer }) => {
    observer.disconnect();
    return samples.filter((s, i) => i === 0 || JSON.stringify(s) !== JSON.stringify(samples[i - 1]));
  });
  log.samples.preview = preview;
  assert(preview.every(([n]) => n === 0 || n === 3), 'больше одного кольца');
  const tentative = preview.filter(([, disabled]) => disabled === 'true');
  assert(tentative.length > 0, 'ожидание второго касания не проверено');
  assert(tentative.every(([n, , x, y]) => n === 3 && x > 0 && y > 0), 'пропала предварительная метка');
  assert(new Set(tentative.map(s => s[2])).size === 2, 'не видно переноса метки');
  assert(tentative.every(s => s[4] !== 'true' && s[5]?.includes('Проверьте метку')),
    'кольцо появилось, а проверка или подпись отстаёт');
  await shot('prior');
  await visibleInk('prior');
  await check('miss', 'film-check');
  await show('film-retry');
  await check('again', 'film-retry');
  await place(0.59, -0.09);
  await check('hit', 'film-check');
  assert.equal(await seen('film-retry'), 0);
  await show('film-next');
}
async function scenario() {
  console.log(fingerprint);
  const delayedReply = ['--leave', '--manual', '--late'].some(flag => process.argv.includes(flag));
  if (delayedReply) await p.addInitScript(holdReply);
  await p.goto(origin);
  if (process.argv.includes('--faces')) return faces({ p, tap, shot, show, wait, log });
  await tap('accept-disclaimer'); await tap('doctor-portrait-2');
  const account = process.argv.includes('--profile') && [await id('doctor-first').inputValue(), await id('doctor-last').inputValue()];
  await tap('doctor-submit');
  if (account) await identity(...account);
  else if (process.argv.includes('--recap')) await recapTest({ p, id, show, seen, tap, shot, wait, words, log, promptInView, large });
  else if (process.argv.includes('--resume-briefing')) await branching({ p, id, seen, show, words, wait, tap, shot, log, promptInView, large });
  else if (process.argv.includes('--signals')) await signals({ p, id, seen, show, words, wait, tap, shot, out, log, promptInView, large });
  else if (process.argv.includes('--course')) await courseRun({ p, id, seen, show, words, wait, tap, shot, log, promptInView, large });
  else if (process.argv.includes('--choice') || process.argv.includes('--deck')) {
    await interviewChoice({ p, id, seen, show, words, tap, shot, log, promptInView, deck: process.argv.includes('--deck') });
  }
  else if (process.argv.includes('--reason')) await reasonTrail({ id, seen, show, words, wait, tap, shot, date, order, promptInView, log });
  else if (process.argv.includes('--questions')) await findQuestion();
  else if (process.argv.includes('--impact')) await labImpact({ p, id, seen, show, words, wait, tap, shot, date, log, promptInView, order });
  else if (process.argv.includes('--lab-help')) await labHelp();
  else if (process.argv.includes('--first-grade')) await firstGrade();
  else if (process.argv.includes('--film-entry')) await exposure();
  else if (process.argv.includes('--follow')) await followReport();
  else if (process.argv.includes('--tape')) await seeTape({ p, id, show, tap, words, wait, shot, date, log, promptInView });
  else if (process.argv.includes('--precision')) await exactDecision({ id, show, seen, words, wait, tap, shot, date, order, log, promptInView, large });
  else if (process.argv.includes('--alerts')) await twoAlerts({ tap, id, order, date, shot, words, show, log });
  else if (process.argv.includes('--queue')) await sampleOrder({ p, id, show, seen, tap, wait, shot, words, log, promptInView });
  else if (process.argv.includes('--far')) await farRows({ id, show, words, wait, tap, shot, date, promptInView, log });
  else if (process.argv.includes('--story')) await compareStory({ p, id, show, seen, words, wait, tap, shot, date, order, log, promptInView });
  else if (process.argv.includes('--fold')) await foldNew({ p, id, show, seen, tap, words, wait, shot, date, log, promptInView });
  else if (process.argv.includes('--earned')) await earnedGoal({ p, id, show, seen, tap, words, wait, shot, order, date, log, promptInView });
  else if (process.argv.includes('--moved')) await movedForm({ p, id, tap, words, wait, shot, date, log, promptInView, large });
  else if (delayedReply || process.argv.includes('--long')) {
    await longTalk({ p, id, tap, words, wait, shot, date, log, promptInView, large, delayedReply });
  } else if (process.argv.includes('--mark')) await markEdge({ id, show, seen, tap, words, wait, shot, date, log, promptInView });
  else if (process.argv.includes('--two-visits')) await twoVisits({ id, show, seen, tap, words, wait, shot, order, date, log, promptInView });
  else if (process.argv.includes('--one-choice')) await chooseOne();
  else if (process.argv.includes('--compare-routes')) await compareRoutes();
  else if (process.argv.includes('--notes')) await historyNotes();
  else if (process.argv.includes('--topics')) await topics();
  else if (process.argv.includes('--same-day')) await sameDay();
  else if (process.argv.includes('--clarify')) await clarify();
  else if (process.argv.includes('--reading')) await reading();
  else if (process.argv.includes('--schedule')) await schedule();
  else if (process.argv.includes('--review')) await review();
  else if (process.argv.includes('--dialogue')) await dialogue();
  else {
    if (!process.argv.includes('--film-only')) await calendar();
    await film();
  }
}

try {
  await scenario();
  assert.deepEqual(log.issues, []);
  console.log('Проверено', log);
} catch (error) {
  await shot('failure').catch(() => {});
  console.error('Экран', p.url(), (await p.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 565));
  throw error;
} finally {
  writeFileSync(join(out, 'proof.json'), JSON.stringify(log, null, 2));
  await browser.close();
}
