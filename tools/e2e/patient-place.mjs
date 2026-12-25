// После экспорта запустить continuity.mjs с --moved, --long, --late, --manual или --leave.
import assert from 'node:assert/strict';

// Верхний раздел раскрыт после нижнего. ЭКГ меняет высоту верхнего раздела ещё раз,
// хотя у соседа внизу остались прежние размеры. Не подводим строку к пальцу автоматически.
export async function movedForm({ p, id, tap, words, wait, shot, date, promptInView, large }) {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order'); await tap('order-sec-lab');
  await tap('exam-exam.tsh', 850); await tap('exam-exam.ft4', 700);
  await tap('order-send', 1150);
  await tap('tab-ask'); await tap('tab-order');
  await tap('order-sec-rapid'); await tap('exam-exam.ecg'); await tap('order-send', 950);
  for (const test of ['ecg', 'tsh', 'ft4']) {
    await tap('visit-wait', 1300);
    await promptInView(id('ready-exam.' + test), 'ready-' + test);
  }
  const clock = await words('visit-clock');
  const check = id('exam-exam.cbc');
  const salt = id('exam-exam.electrolytes');
  const before = async () => {
    await (large ? salt : check).evaluate((row, large) => {
      const pane = row.closest('[data-testid="pane-order"]');
      pane.scrollTop += row.getBoundingClientRect().top - pane.getBoundingClientRect().top - (large ? 2 : 96);
    }, large);
    await wait(560);
  };
  await before();
  const position = async (row, name) => {
    await promptInView(row, name);
    const r = await row.boundingBox();
    return { y: r.y, x: r.x + 82, center: r.y + r.height / 2 };
  };
  const blood = await position(check, 'before');
  const sodium = await position(salt, 'neighbour');
  await shot('before');
  await p.touchscreen.tap(blood.x, blood.center);
  await wait(1100); await shot('one');
  assert.equal(await check.getAttribute('aria-checked'), 'true');
  const first = await position(check, 'one');
  assert(Math.abs(blood.y - first.y) <= 1, 'строка ушла из-под пальца');
  await position(salt, 'second-target');
  await p.touchscreen.tap(sodium.x, sodium.center);
  await wait(1100); await shot('both');
  for (const [row, origin, name] of [[check, blood, 'cbc'], [salt, sodium, 'salt']]) {
    assert.equal(await row.getAttribute('aria-checked'), 'true');
    assert(Math.abs((await position(row, name)).y - origin.y) <= 1, 'после второй отметки список сдвинулся');
  }
  assert.equal(await words('visit-clock'), clock);
  assert.match(await words('order-bar'), /Отмечено 2.*600/);
  await tap('tab-card'); await tap('tab-order', 920);
  await position(check, 'returned');
  assert.equal(await salt.getAttribute('aria-checked'), 'true');
  await tap('exam-exam.electrolytes', 640);
  assert.match(await words('order-sum'), /Отмечено 1.*350/);
  await tap('exam-exam.electrolytes', 710);
  assert.equal(await words('visit-clock'), clock);
  await tap('order-send', 1250);
  await promptInView(id('stamp-exam.cbc'), 'stamp');
  await promptInView(id('stamp-exam.electrolytes'), 'stamp-second');
  assert.match(await words('visit-clock'), /1 900/);
  await shot('sent');
}

// Пограничная проверка. Время получения размеров строки контролирует только стенд.
// Текст и очерёдность ответов даёт игра. Не меняем её часы и таймеры.
export function holdReply() {
  const Original = window.ResizeObserver;
  const pending = [];
  let released = false;
  window.ResizeObserver = class extends Original {
    constructor(callback) {
      super((entries, observer) => {
        const delayed = entries.filter(e => !released && e.target.dataset.testid === 'done-exam.ask_chest_pain');
        if (delayed.length) pending.push(() => callback(delayed, observer));
        const now = entries.filter(e => !delayed.includes(e));
        if (now.length) callback(now, observer);
      });
    }
  };
  window.releaseReply = () => {
    released = true;
    for (const flush of pending) flush();
    return pending.length;
  };
}

export async function longTalk({ p, id, tap, words, wait, shot, date, log, promptInView, large, delayedReply }) {
  await tap('menu-daily'); await tap('daily-' + date);
  for (const key of ['onset', 'complaints', 'general', 'urinary', 'abdomen', 'tick', 'back']) {
    await tap('exam-exam.ask_' + key, 920);
  }
  await id('talk-questions').evaluate(el => { el.scrollTop = 0; });
  await wait(420);
  await shot('back');
  const row = id('more-exam.ask_chest_pain');
  await tap('exam-exam.ask_chest_pain', 1400);
  if (delayedReply) {
    let pos;
    const manual = process.argv.includes('--manual');
    const page = id(manual ? 'pane-ask' : 'pane-order');
    if (manual) {
      const screen = await page.boundingBox();
      const original = await page.evaluate(el => el.scrollTop);
      const finger = await p.context().newCDPSession(p);
      for (let i = 0; i <= 8; i++) {
        await finger.send('Input.dispatchTouchEvent', {
          type: i === 0 ? 'touchStart' : 'touchMove',
          touchPoints: [{ x: 143, y: screen.y + screen.height * (0.16 + 0.08 * i) }],
        });
        await wait(41);
      }
      await wait(190);
      await finger.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await finger.detach();
      await wait(660);
      pos = await page.evaluate(el => el.scrollTop);
      assert(original - pos > 30, 'жест не сдвинул ленту');
      await shot('drag');
    } else if (process.argv.includes('--leave')) {
      await tap('tab-order'); await tap('order-sec-lab');
      await id('exam-exam.cbc').scrollIntoViewIfNeeded();
      await wait(480);
      pos = await id('pane-order').evaluate(el => el.scrollTop);
      assert(pos > 100);
    }
    log.samples.held = await p.evaluate(() => window.releaseReply());
    assert(log.samples.held > 0, 'не задержали измерения');
    await wait(1050);
    if (pos !== undefined) {
      const after = await page.evaluate(el => el.scrollTop);
      log.samples.offsets = [pos, after];
      assert(Math.abs(after - pos) <= 1, 'старая реплика сдвинула лист');
      await shot('other');
      return;
    }
  }
  await shot('new');
  assert.match(await words('talk-compare'), /8/);
  assert.match(await words('more-exam.ask_chest_pain'), /Ответы расходятся/);
  await promptInView(id('reply-hint-exam.ask_chest_pain'), 'hint');
  if (!large) await promptInView(row, 'answer');
}
