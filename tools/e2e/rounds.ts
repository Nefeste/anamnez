// Сценарии 1.1.15–1.1.17. Сначала npm run export:web, затем bun tools/e2e/rounds.ts.
// Отдельно от большого smoke.ts, чтобы зафиксировать игровой день и заново открыть приложение.
import assert from 'node:assert/strict';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { chromium, type Page } from 'playwright';

const root = resolve(import.meta.dir, '../../dist-web');
const origin = 'http://localhost/';
const url = new URL(origin);
const large = process.argv.includes('--large');
const carried = process.argv.includes('--legacy');
const cases = large ? [
  { width: 360, height: 640, dark: false, right: true },
  { width: 360, height: 640, dark: true, right: false },
] : [
  { width: 360, height: 740, dark: false, right: false },
  { width: 412, height: 915, dark: true, right: true },
  { width: 360, height: 740, dark: true, right: false },
  { width: 412, height: 915, dark: false, right: true },
];

// Все проверки сохраняются. После прерывания стенда можно повторить
// один самостоятельный профиль, например --large --profile=360-dark-large.
const profile = process.argv.find(x => x.startsWith('--profile='))?.slice('--profile='.length);
const runs = cases.map(c => ({
  ...c, key: `${c.width}-${c.dark ? 'dark' : 'light'}${large ? '-large' : ''}`,
})).filter(c => profile === undefined || c.key === profile);
assert.equal(runs.length, profile === undefined ? cases.length : 1, 'Профиль не входит в выбранный набор');
const browser = await chromium.launch();

async function play(page: Page, dir: string, right: boolean) {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  // Внешняя сеть не нужна. У каждого прохода чистое хранилище и один случай базы 88.
  await page.route('**/*', async route => {
    const req = new URL(route.request().url());
    if (req.origin !== url.origin) return route.abort();
    const file = resolve(root, '.' + decodeURIComponent(req.pathname));
    if (file !== root && !file.startsWith(root + sep)) return route.abort();
    const path = statSync(file, { throwIfNoEntry: false })?.isFile() ? file : join(root, 'index.html');
    await route.fulfill({ path });
  });
  await page.clock.install({ time: new Date('2026-12-23T09:00:00Z') });
  if (carried) await page.addInitScript(() => {
    const key = 'anamnez:saves/daily.json';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      schemaVersion: 1, savedAt: '2026-12-23T08:00:00Z',
      data: { '2026-12-23': { base: 88, pick: 1, steps: [{ hyp: 'cond.arvi' }, { hyp: 'cond.arvi' }] } },
    }));
  });
  if (large) await page.addInitScript(() => {
    const key = 'anamnez:saves/settings.json';
    if (!localStorage.getItem(key)) localStorage.setItem(key, JSON.stringify({
      schemaVersion: 1, savedAt: 'e2e', data: { textScale: 1.3, sound: 0, music: 0 },
    }));
  });
  page.setDefaultTimeout(60_000);
  const el = (id: string) => page.locator(`[data-testid="${id}"]:visible`).last();
  const shown = (id: string) => el(id).waitFor({ state: 'visible' });
  const read = (id: string) => el(id).innerText();
  // Считаем паузу по часам страницы. На медленном стенде между событиями
  // в браузере проходило лишь 207 мс за 450 мс ожидания в процессе теста.
  const pause = (ms: number) => page.evaluate(delay => new Promise<void>(done => setTimeout(done, delay)), ms);
  const tap = async (id: string) => {
    await el(id).tap();
    await pause(450);
  };
  const box = async (id: string) => {
    const bounds = await el(id).boundingBox();
    assert(bounds, id);
    return bounds;
  };
  const repeats: { id: string; interval: number; next: string }[] = [];
  // Последовательные вызовы Playwright на занятой машине могут разделить
  // больше 360 мс. Сверяем время и смену кнопки по двум событиям самой страницы.
  const doubleTap = async (id: string, next: RegExp, interval = 180) => {
    const clock = page.clock;
    const now = await page.evaluate(() => Date.now());
    await clock.pauseAt(new Date(now + 2000));
    try {
      const r = await box(id);
      const x = r.x + r.width / 2;
      const y = r.y + r.height / 2;
      const log = await page.evaluateHandle(() => {
        const events: { id: string; at: number }[] = [];
        const record = (event: MouseEvent) => {
          const target = event.target as Element;
          events.push({ id: target.closest('[data-testid]')?.getAttribute('data-testid') ?? '', at: event.timeStamp });
        };
        document.addEventListener('click', record, true);
        return () => {
          document.removeEventListener('click', record, true);
          return events;
        };
      });
      await page.touchscreen.tap(x, y);
      await clock.runFor(interval);
      await page.touchscreen.tap(x, y);
      const events = await log.evaluate(readLog => readLog());
      await log.dispose();
      assert.equal(events.length, 2, id);
      assert.equal(events[0].id, id);
      assert.match(events[1].id, next);
      assert.equal(events[1].at - events[0].at, interval, id);
      repeats.push({ id, interval, next: events[1].id });
    } finally {
      await clock.resume();
    }
    await pause(450);
  };
  // У CanvasKit есть и аппаратная поверхность. Проверяем показанный кадр, не перехватывая его контекст.
  const filmReady = async () => {
    await shown('viewer-picture');
    await shown('film-ready');
    for (let i = 0; i < 25; i++) {
      const png = await el('viewer-picture').screenshot({ type: 'png' });
      const contrast = await page.evaluate(async src => {
        const picture = new Image();
        picture.src = src;
        await picture.decode();
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 24;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(picture, 0, 0, 24, 24);
        const row = ctx.getImageData(0, 8, 24, 8).data.filter((_, j) => j % 4 === 1);
        return Math.max(...row) - Math.min(...row);
      }, 'data:image/png;base64,' + png.toString('base64'));
      if (contrast > 32) return;
      await page.waitForTimeout(200);
    }
    assert.fail('Вместо снимка осталось пустое поле');
  };
  type Area = [left: number, top: number, right: number, bottom: number];
  type Target = { scene: string; id: string; width: number; height: number; visible: Area | null };
  const measurements: Target[] = [];
  const snapshot = async (name: string, ...targets: string[]) => {
    const active: { id: string; area: Area }[] = [];
    for (const id of targets) {
      const { width, height } = await box(id);
      assert(width >= 48 && height >= 48, `${id} · ${width} × ${height}`);
      assert(await el(id).evaluate(e => e.scrollWidth <= e.clientWidth + 1), id);
      // Прокручиваемая карточка может продолжаться под закреплённой клавишей.
      // Сравниваем только реально открытые части, с учётом обрезки всеми родителями.
      const visible = await el(id).evaluate(e => new Promise<Area | null>(resolve => {
        const observer = new IntersectionObserver(([entry]) => {
          observer.disconnect();
          const r = entry.intersectionRect;
          resolve(r.width && r.height ? [r.left, r.top, r.right, r.bottom] : null);
        });
        observer.observe(e);
      }));
      measurements.push({ scene: name, id, width, height, visible });
      if (!visible) continue;
      const [x, y, endX, endY] = visible;
      for (const { id: other, area: [l, t, r, b] } of active) {
        const dx = Math.min(r, endX) - Math.max(l, x);
        const dy = Math.min(b, endY) - Math.max(t, y);
        assert(dx <= 1 || dy <= 1, `${name} · пересечение ${other} и ${id} (${dx} × ${dy})`);
      }
      active.push({ id, area: visible });
      if (endX - x >= 48 && endY - y >= 48 && await el(id).isEnabled()) {
        assert(await el(id).evaluate((e, [cx, cy]) => e.contains(document.elementFromPoint(cx, cy)),
          [(x + endX) / 2, (y + endY) / 2]), `${name} · центр ${id} закрыт`);
      }
    }
    await page.screenshot({ path: join(dir, name + '.png') });
  };
  const home = async () => {
    await page.goto(origin, { waitUntil: 'domcontentloaded' });
    await shown('menu-briefing');
  };
  await page.goto(origin);
  await tap('accept-disclaimer');
  await tap('doctor-portrait-2');
  await tap('doctor-submit');
  await shown('menu-briefing');
  await snapshot('menu', 'menu-briefing', 'menu-daily', 'menu-campaign');
  await tap('menu-daily');
  await shown('daily-base');
  assert.match(await read('daily-rules'), /первая оценка/);
  if (large) assert(await el('daily-rules').evaluate(e => parseFloat(getComputedStyle(e).fontSize) > 19));
  await snapshot('daily', 'daily-2026-12-23');
  await page.locator('[data-testid^="daily-20"]:visible').first().tap();
  await shown('visit-clock');
  const start = await read('visit-clock');
  const header = await box('visit-complaints');
  await tap('visit-complaints');
  await tap('complaint-sym.epigastric_pain');
  await shown('reply-help');
  await snapshot('complaints', 'complaint-sym.epigastric_pain', 'complaints-sheet-close');
  await tap('complaints-sheet-close');
  assert.equal(await read('visit-clock'), start);
  assert.deepEqual(await box('visit-complaints'), header);

  await tap('exam-exam.ask_onset');
  await shown('done-exam.ask_onset');
  const tabs = ['tab-card', 'tab-ask', 'tab-examine', 'tab-order', 'visit-decide'];
  await snapshot('onset', ...tabs, 'visit-complaints', 'likely-open', 'likely-close', 'more-exam.ask_onset');
  for (const id of tabs) {
    assert(await el(id).evaluate(e => [...e.querySelectorAll('*')].every(x =>
      getComputedStyle(x).textOverflow !== 'ellipsis' || x.scrollWidth <= x.clientWidth + 1)), id + ' обрезано');
  }
  const said = await box('said-yes-exam.ask_onset');
  const chatArea = await box('pane-ask');
  assert(said.y >= chatArea.y - 1 && said.y + said.height <= chatArea.y + chatArea.height + 1, 'начало ответа вне беседы');
  const hint = await box('reply-hint-exam.ask_onset');
  assert(hint.y >= chatArea.y - 1 && hint.y + hint.height <= chatArea.y + chatArea.height + 1, 'вход в полный ответ вне беседы');
  assert.doesNotMatch(await read('done-exam.ask_onset'), /кашля/);
  await tap('more-exam.ask_onset');
  assert.match(await read('reply-cough'), /кашл/);
  await tap('reply-sheet-close');
  const before = await read('visit-clock');
  await tap('likely-open');
  await snapshot('choice', 'likely-ask-exam.ask_abdomen', 'likely-sheet-close');
  const choice = await box('likely-ask-exam.ask_abdomen');
  assert(choice.y + choice.height <= (await box('likely-sheet-close')).y, 'вопросы не видны до прокрутки');
  await tap('likely-sheet-close');
  assert.equal(await read('visit-clock'), before);
  await tap('likely-open');
  // Расспрос в конце длинного листа. Его результат должен начинаться с ответа даже после прокрутки.
  await el('likely-ask-exam.ask_abdomen').evaluate(e => e.scrollIntoView({ block: 'start' }));
  await tap('likely-ask-exam.ask_abdomen');
  await shown('likely-answer');
  const reply = await box('likely-reply');
  assert(reply.y >= (await box('likely-sheet')).y && reply.y + reply.height <= (await box('likely-sheet-close')).y,
    'ответ не виден целиком после выбора вопроса');
  const words = await read('likely-answer');
  const compare = await read('likely-sheet');
  // В 1.1.17 до решения видны целые проценты. В старой партии сохранился другой ответ.
  const delta = await read('comparison-cond.dyspepsia_functional');
  assert.equal(delta.replaceAll('\u00a0', ' '), carried ? '13 → 10 %' : '13 → 17 %');
  if (carried) {
    assert.match(compare, /Прямого довода/);
    assert.match(compare, /Тошноты нет/);
  } else {
    assert.match(compare, /Функциональная диспепсия\s+13 → 17\s+%\s+За · Тошнота/);
    assert.match(compare, /Против · Тяжести после еды нет/);
  }
  await snapshot('shift', 'likely-sheet-close');
  await tap('likely-sheet-close');
  const chat = await read('done-exam.ask_abdomen');
  const after = await read('visit-clock');
  assert.notEqual(after, before);
  // В 1.1.16 пациент отрицает конкретный признак. Отсутствие одного вида боли не описывает её течение.
  assert.doesNotMatch(words + ' ' + chat, /Стул обычный|Боль нарастала постепенно/);
  const main = carried ? ['Частого жидкого стула нет', 'Аппетита нет'] : ['Тошнота', 'Аппетит сохранён'];
  for (const detail of [...main, 'Внезапной «кинжальной» боли не было', 'С едой боль не связана']) {
    assert(words.includes(detail) && chat.includes(detail), detail);
  }
  await tap('more-exam.ask_abdomen');
  await shown('reply-comparison');
  await snapshot('details', 'detail-sym.diarrhea', 'detail-sym.fatty_food', 'reply-sheet-close');
  await tap('detail-sym.fatty_food');
  await shown('reply-help');
  await tap('detail-sym.fatty_food');
  assert.equal(await el('reply-help').count(), 0);
  await tap('reply-sheet-close');
  assert.equal(await read('visit-clock'), after);

  // Длинный путь десятого игрока. Общая A сочетается с C за обоснованность.
  if (right) {
    await tap('tab-examine');
    await tap('body-belly');
    await tap('exam-exam.abdomen_palpation');
    await tap('tab-order');
    await tap('order-sec-endo');
    await tap('exam-exam.egd');
    await tap('order-send');
    await tap('visit-wait');
    await shown('done-exam.egd');
    await snapshot('exams', 'visit-decide');
  }
  await tap('visit-decide');
  await tap(right ? 'hint-cond.dyspepsia_functional' : 'hint-cond.arvi');
  await tap('decision-to-plan');
  await tap(right ? 'tx-tx.ppi' : 'tx-tx.rest_fluids');
  await tap('setting-home');
  await tap('visit-finish');
  const note = await read('visit-effect');
  assert.match(note, right ? /могло помочь/ : /не было лечения причины/);
  assert.match(await read('visit-outcome'), /Через неделю без изменений/);
  await snapshot('result', 'visit-path');
  await tap('visit-path');
  await tap('visit-path-sheet-close');
  assert.match(await read('visit-recorded'), /отдельно от смен/);
  const score = await read('visit-overall');
  if (right) {
    assert.equal(score, 'A');
    assert.match(await read('grade-defensibility'), /^C/);
  }
  await el('grade-defensibility').evaluate(e => e.scrollIntoView({ block: 'center' }));
  await snapshot('grades', 'grade-defensibility', 'visit-bill', 'grade-accuracy', 'grade-treatment', 'grade-safety', 'grade-setting', 'grade-overall');
  for (const key of ['accuracy', 'defensibility', 'treatment', 'safety', 'setting', 'overall']) {
    await tap('grade-' + key);
    const copy = (await read('grade-sheet')).replaceAll('\u00a0', ' ');
    assert(copy.length > 40 && !copy.includes('undefined'), key);
    if (key === 'defensibility') {
      assert.match((await read('support-scale')).replaceAll('\u00a0', ' '), /от 75 %/);
      assert.match(copy, /90 %/);
      if (right) for (const phrase of [
        carried ? 'Пальпация живота · 10 → 27 %' : 'Пальпация живота · 17 → 37 %',
        carried ? '1 → 3 из 10' : '2 → 4 из 10',
        carried ? '30 % по модели игры' : '44 % по модели игры',
        'Для B нужно набрать 50 %',
      ]) {
        assert(copy.includes(phrase), phrase);
      }
      await snapshot('confidence', 'grade-sheet-close');
      // Врач не достиг своей цели. Пример должен открываться и в таком случае.
      await tap('grade-reference');
      await shown('grade-example');
      await snapshot('example', 'grade-sheet-close');
      await tap('grade-sheet-close');
      assert.equal((await read('grade-sheet')).replaceAll('\u00a0', ' '), copy);
    }
    await tap('grade-sheet-close');
    assert.equal(await read('visit-overall'), score);
  }
  await tap('visit-bill');
  await snapshot('bill', 'visit-bill-sheet-close');
  await tap('visit-bill-sheet-close');
  assert.equal(await read('visit-effect'), note);

  await tap('daily-to-list');
  assert((await read('daily-2026-12-23')).includes('Сыгран: ' + score));
  await home();
  await el('menu-badge').filter({ hasText: 'в сменах пока нет приёмов' }).waitFor();
  assert.match(await el('menu-badge').getAttribute('aria-label') ?? '', /в сменах пока нет приёмов/);
  assert((await read('menu-daily')).includes('сегодня сыгран: ' + score));
  await snapshot('credits', 'menu-badge');
  await tap('menu-badge');
  assert.match(await read('profile-calendar'), /Сыграно дней — 1/);
  assert.match(await read('archive-daily'), /первая оценка/);
  await snapshot('profile', 'profile-daily');
  await tap('profile-daily');
  assert((await read('daily-2026-12-23')).includes('Сыгран: ' + score));
  await home();
  await tap('menu-briefing');
  await snapshot('question', 'interview-topic-0', 'interview-topic-1');
  // Касание прервано системой до отпускания. При следующем удержании
  // должен открыться один ответ, а версия под той же точкой не должна выбираться.
  const input = await page.context().newCDPSession(page);
  const topic = await box('interview-topic-0');
  const touchPoints = [{ x: topic.x + topic.width / 2, y: topic.y + topic.height / 2 }];
  for (const type of ['touchCancel', 'touchEnd'] as const) {
    await input.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints });
    await pause(650);
    assert.equal(await el('interview-reply').count(), 0);
    await input.send('Input.dispatchTouchEvent', { type, touchPoints: [] });
    if (type === 'touchCancel') {
      await pause(450);
      assert.equal(await el('interview-topic-0').count(), 1);
      assert.equal(await el('interview-reply').count(), 0);
    }
  }
  await input.detach();
  await shown('interview-reply');
  assert.equal(await el('interview-result').count(), 0);
  // Быстрый выбор в другой точке сразу после появления версий не теряется.
  await tap('interview-guess-1');
  await shown('interview-result');
  await doubleTap('interview-other', /^interview-guess-[01]$/, 359);
  await shown('interview-reply');
  assert.equal(await el('interview-result').count(), 0);
  assert.equal(await el('interview-difference').count(), 0);
  await tap('interview-guess-1');
  assert.match(await read('interview-difference'), /другая версия/);
  await snapshot('switch', 'interview-next');
  await tap('interview-next');
  await shown('film-show');
  await filmReady();
  await snapshot('film', 'film-check', 'film-show');
  await doubleTap('film-show', /^film-retry$/);
  await shown('film-retry');
  assert.equal(await el('film-show').count(), 0);
  await filmReady();
  await snapshot('revealed', 'film-retry', 'film-next');
  await tap('film-retry');
  await shown('film-check');
  await filmReady();
  const b = await box('viewer-picture');
  // Снимок ключицы в первом задании, точка внутри области при любом из двух размеров.
  const w = Math.min(b.width, b.height / 0.62);
  await page.touchscreen.tap(b.x + b.width / 2 + 0.09 * w, b.y + b.height / 2 - 0.09 * w * 0.62);
  await tap('film-check');
  await shown('film-next');
  assert.equal(await el('film-retry').count(), 0);
  await filmReady();
  await snapshot('hit', 'film-next');
  await tap('film-next');
  await snapshot('queue', 'lab-0', 'lab-1', 'lab-2', 'lab-undo', 'lab-check');
  await tap('lab-0');
  await tap('lab-2');
  assert.match(await read('lab-0'), /Лаборатория/);
  await tap('lab-1');
  await doubleTap('lab-check', /^lab-next$/);
  await shown('lab-scale');
  assert.equal(await el('briefing-result').count(), 0);
  const scale = await read('lab-scale');
  const limit = (await box('lab-limit-0')).x;
  const work = (await box('lab-work-0')).width;
  await snapshot('slow', 'lab-solution', 'lab-next');
  await tap('lab-solution');
  assert.equal(await read('lab-scale'), scale);
  assert(Math.abs((await box('lab-limit-0')).x - limit) < 1);
  assert(Math.abs((await box('lab-work-0')).width - work) < 1);
  await snapshot('solution', 'lab-next');
  await tap('lab-next');
  const first = await read('briefing-result');
  assert.match(first, /0 из 3/);
  assert.match(first, /Версия выбрана верно на тренировке/);
  assert.match(first, /Получилось на тренировке/);
  await snapshot('result-before', 'practice-lab', 'briefing-back', 'briefing-again');
  await home();
  await tap('menu-briefing');
  assert.equal(await read('briefing-result'), first);
  await tap('practice-lab');
  await tap('lab-1');
  const pick = await read('lab-1');
  await tap('practice-leave');
  assert.equal(await read('briefing-result'), first);
  await tap('practice-lab');
  assert.notEqual(await read('lab-1'), pick);
  await tap('lab-1');
  await home();
  await el('menu-briefing').filter({ hasText: 'Продолжить тренировку' }).waitFor();
  await tap('menu-briefing');
  assert.equal(await read('lab-1'), pick);
  await snapshot('restored', 'practice-leave');
  await tap('lab-2');
  await tap('lab-0');
  await tap('lab-check');
  await shown('lab-next');
  assert.equal(await el('practice-leave').count(), 0);
  assert.equal(await el('lab-retry').count(), 0);
  await tap('lab-next');
  const fixed = await read('briefing-result');
  assert.match(fixed, /0 из 3/);
  assert.equal(fixed.match(/Получилось на тренировке/g)?.length, 2);
  assert.equal(await el('practice-lab').count(), 0);
  await home();
  await tap('menu-briefing');
  assert.equal(await read('briefing-result'), fixed);
  await snapshot('result-after', 'briefing-again');

  // Следующие две тройки идём из итогов, без подмены номера или данных сохранения.
  const finishQueue = async () => {
    for (const i of [0, 1, 2]) await tap('lab-' + i);
    await tap('lab-check');
    await tap('lab-next');
  };
  const seeFilm = async () => {
    await filmReady();
    await tap('film-show');
    await tap('film-next');
  };
  await tap('briefing-again');
  await seeFilm();
  await finishQueue();
  await tap('interview-topic-0');
  await tap('interview-guess-0');
  await tap('interview-next');
  await tap('briefing-again');
  await finishQueue();
  // В третьей партии оба ответа усиливают одну версию. Проверяем оба порядка.
  await tap(right ? 'interview-topic-1' : 'interview-topic-0');
  await tap('interview-guess-1');
  assert.match(await read('interview-result'), /Верно/);
  assert.equal(await el('interview-difference').count(), 0);
  await snapshot('first-fact', 'interview-other', 'interview-next');
  await tap('interview-other');
  const secondFact = await read('interview-reply');
  await snapshot('second-fact', 'interview-guess-0', 'interview-guess-1');
  await home();
  await tap('menu-briefing');
  assert.equal(await read('interview-reply'), secondFact);
  assert.equal(await el('interview-difference').count(), 0);
  await tap('interview-guess-1');
  assert.match(await read('interview-result'), /Верно/);
  const compared = await read('interview-difference');
  assert(compared.includes(right ? '+5, теперь +1' : '+1, теперь +5'), compared);
  const difference = await box('interview-difference');
  assert(difference.y > 0 && difference.y + difference.height <= (await box('interview-next')).y);
  await snapshot('same', 'interview-next');
  await tap('interview-next');
  await seeFilm();
  assert.match(await read('summary-interview'), /Острый риносинусит/);
  assert.match(await read('recap-interview'), right ? /\+5/ : /\+1/);
  assert.equal(await el('practice-interview').count(), 0);

  // Случай из энциклопедии. Время фиксируем до входа, чтобы повторить зерно осмотра без жалоб.
  await page.clock.setFixedTime(new Date('2026-12-23T09:00:00Z'));
  await page.goto(origin + 'encyclopedia/article/cond.hypertension_new');
  await tap('enc-study');
  await shown('visit-checkup');
  assert.match(await read('visit-checkup'), /Жалоб нет/);
  assert.equal(await el('visit-complaints').count(), 0);
  await snapshot('checkup', 'visit-decide');
  assert.deepEqual(errors, []);
  writeFileSync(join(dir, 'taps.json'), JSON.stringify(repeats, null, 2) + '\n');
  writeFileSync(join(dir, 'sizes.json'), JSON.stringify(measurements, null, 2) + '\n');
}

try {
  for (const { width, height, dark, right, key } of runs) {
    const dir = join(import.meta.dir, carried ? 'out/rounds-history' : 'out/rounds', key);
    mkdirSync(dir, { recursive: true });
    const page = await browser.newPage({
      viewport: { width, height }, deviceScaleFactor: 1, locale: 'ru-RU', timezoneId: 'Asia/Almaty',
      hasTouch: true, isMobile: true, colorScheme: dark ? 'dark' : 'light',
    });
    try {
      await play(page, dir, right);
      console.log('Пройдено', key);
    } catch (error) {
      await page.screenshot({ path: join(dir, 'failure.png') }).catch(() => {});
      throw error;
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}
