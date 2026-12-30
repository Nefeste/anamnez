// Играем в браузере без подмены подписей и результатов. Дата фиксирует один и тот же
// случай на каждом запуске. Ниже только доступные игроку действия из сценария rounds.ts.
import assert from 'node:assert/strict';
import { sequence } from '../../src/state/briefing';
import type { Page } from 'playwright';

type Capture = (name: string) => Promise<void>;
const DAY = '2026-12-23';

function controls(page: Page) {
  const visible = (id: string) => page.locator(`[data-testid="${id}"]:visible`).last();
  const tap = async (id: string) => {
    await visible(id).tap();
    // Две следующие друг за другом команды могут занимать одно место под пальцем.
    await page.evaluate(() => new Promise<void>(done => setTimeout(done, 450)));
  };
  return { visible, tap };
}

export async function openMenu(page: Page, base: string) {
  await page.clock.install({ time: new Date(DAY + 'T09:00:00Z') });
  await page.goto(base);
  const { tap, visible } = controls(page);
  await tap('accept-disclaimer');
  await tap('doctor-portrait-2');
  await tap('doctor-submit');
  await visible('menu-briefing').waitFor();
}

export async function daily(page: Page, capture: Capture) {
  const { tap, visible } = controls(page);
  await tap('menu-daily');
  for (const repeat of [false, true]) {
    await tap('daily-' + DAY);
    if (repeat) await tap('tab-ask');
    await tap('exam-exam.ask_onset');
    await tap('tab-examine');
    await visible('body-belly').waitFor();
    if (!repeat) {
      await tap('likely-close');
      await capture('01-exam.png');
    }
    // При повторе вкладка и открытая часть схемы могут сохраниться.
    if (await visible('body-belly').getAttribute('aria-expanded') !== 'true') await tap('body-belly');
    await tap('exam-exam.abdomen_palpation');
    await tap('tab-ask');
    await tap('exam-exam.ask_abdomen');
    if (!repeat) {
      await tap('tab-order');
      await tap('order-sec-endo');
      await tap('exam-exam.egd');
      await tap('order-send');
      await tap('visit-wait');
      await visible('done-exam.egd').waitFor();
    }
    await tap('visit-decide');
    await tap(repeat ? 'hint-cond.dyspepsia_functional' : 'hint-cond.arvi');
    await tap('decision-to-plan');
    await tap(repeat ? 'tx-tx.ppi' : 'tx-tx.rest_fluids');
    await tap('setting-home');
    await tap('visit-finish');
    await visible('day-recap').waitFor();
    if (!repeat) await tap('daily-to-list');
  }
  const earlier = await visible('attempt-then').innerText();
  const current = await visible('attempt-now').innerText();
  assert.match(earlier, /неверно/);
  assert.match(current, /· верно/);
  assert.match(await visible('summary-credit').innerText(), /неверно/);
  console.log('Две попытки', earlier, current, await visible('attempt-change').innerText());
  await visible('summary-change').waitFor();
  // На повторе показан ход уверенности в выбранной версии, а первая оценка сохранена.
  const trail = (await visible('summary-trail').innerText()).replace(/\s+/g, ' ');
  assert.match(trail, /13 % → 27 % → 37 %/);
  assert.match(current.replace(/\s+/g, ' '), /A · верно/);
  assert.match(earlier.replace(/\s+/g, ' '), /C · неверно/);
  await capture('06-repeat.png');
  await tap('day-options');
  await visible('care-compare').waitFor();
}

// Партии на чистом профиле. Все ответы и контуры получаем нажатием кнопок
// и касанием самого рисунка. Счёт, очередь и задания не подставляем в хранилище.
const turns = [
  { ask: 1, pick: 1, point: [0.52, 0.39, 0.62], send: [1, 2, 0] },
  { ask: 0, pick: 0, point: [0.26, 0.57, 1.10], send: [2, 0, 1] },
  { ask: 1, pick: 1, point: [0.83, 0.75, 0.95], send: [1, 0, 2] },
  { ask: 0, pick: 1, point: null,               send: [2, 1, 0] },
  { ask: 1, pick: 0, point: [0.32, 0.22, 1.10], send: [1, 2, 0] },
  { ask: 1, pick: 1, point: [0.24, 0.15, 1.20], send: [0, 2, 1] },
  { ask: 1, pick: 0, point: [0.70, 0.50, 0.95], send: [2, 0, 1] },
  { ask: 0, pick: 0, point: null,               send: [1, 2, 0] },
  { ask: 0, pick: 1, point: null,               send: [1, 2, 0, 3] },
  { ask: 0, pick: 1, point: [0.81, 0.624, 1.1], send: [2, 1, 3, 0] },
] as const;

export async function briefing(page: Page, capture: Capture) {
  const { tap, visible } = controls(page);
  const read = async (name: string) => (await visible(name).innerText()).replace(/\s+/g, ' ');
  await tap('menu-briefing');
  for (const [i, turn] of turns.entries()) {
    if (i) await tap('briefing-again');
    for (const task of sequence(i)) {
      if (task === 'interview') {
        await tap('interview-topic-' + turn.ask);
        if (i === 9) {
          await tap('forecast-1');
          assert.match(await read('interview-reply'), /Кашель вторую неделю/);
          // Веб-кнопка не публикует aria-selected. Проверяем сохранённый
          // игрой выбор до зачёта, как в проверке восстановления «Летучки».
          await page.waitForFunction(() => {
            const value = localStorage.getItem('anamnez:saves/briefing.json');
            const talk = value && JSON.parse(value).data?.talk;
            return talk?.forecast === 1 && talk.guess === undefined;
          });
          assert.equal(await visible('interview-result').count(), 0);
          await capture('02-question.png');
        }
        await tap('interview-guess-' + turn.pick);
        assert.match(await read('interview-result'), /Верно/);
        if (i === 9) {
          await tap('interview-other');
          await tap('interview-guess-0');
          assert.match(await read('interview-check-0'), /2 : 7/);
          assert.match(await read('interview-check-1'), /7 : 1/);
        }
        await tap('interview-next');
      } else if (task === 'film') {
        await visible('film-ready').waitFor();
        if (i === 2) {
          await page.emulateMedia({ colorScheme: 'dark' });
          assert.match(await read('film-check'), /Оставить метку/);
          assert.match(await read('film-hint'), /кольцо/i);
          await capture('03-xray.png');
          await page.emulateMedia({ colorScheme: 'light' });
        }
        if (turn.point) {
          const [x, y, aspect] = turn.point;
          const field = await visible('film-field').boundingBox();
          assert(field);
          const w = Math.min(field.width, field.height / aspect);
          await page.touchscreen.tap(field.x + field.width / 2 + (x - 0.5) * w,
            field.y + field.height / 2 + (y - 0.5) * w * aspect);
          await page.waitForTimeout(720);
        }
        await tap('film-check');
        await visible('film-next').waitFor();
        assert.equal(await visible('film-retry').count(), 0, 'Нужна проверка снимка №' + (i + 1));
        await tap('film-next');
      } else {
        for (const index of turn.send) await tap('lab-' + index);
        await tap('lab-check');
        await visible('lab-scale').waitFor();
        if (i === 9) {
          assert.match(await read('lab-result'), /32 мин.*Глеб.*26 мин.*26 мин/);
          assert.equal(await read('lab-deadline'), '26');
          assert.equal(await read('lab-slack'), 'Точно в срок');
          await page.waitForTimeout(890);
          // На фотографии должен быть готовый график со всеми четырьмя строками.
          const last = await visible('lab-work-0').boundingBox();
          const next = await visible('lab-next').boundingBox();
          assert(last && next && last.y + last.height < next.y);
          await capture('04-lab.png');
        }
        await tap('lab-next');
      }
    }
    assert.match(await read('briefing-result'), /С первой попытки · 3 из 3/);
  }
  assert.match(await read('briefing-recent'), /10 партий · 30 из 30/);
}
