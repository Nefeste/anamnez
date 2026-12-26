// Играем в браузере без подмены подписей и результатов. Дата фиксирует один и тот же
// случай на каждом запуске. Ниже только доступные игроку действия из сценария rounds.ts.
import assert from 'node:assert/strict';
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
  await capture('06-repeat.png');
  await tap('day-options');
  await visible('care-compare').waitFor();
}

export async function briefing(page: Page, capture: Capture) {
  const { tap, visible } = controls(page);
  await tap('menu-briefing');
  await visible('interview-topic-1').waitFor();
  await capture('02-question.png');
  await tap('interview-topic-0');
  await tap('interview-guess-1');
  await page.emulateMedia({ colorScheme: 'dark' });
  await tap('interview-next');
  await visible('film-ready').waitFor();
  const film = await visible('viewer-picture').boundingBox();
  assert(film);
  // Координаты на первой плёнке колоды, относительно самого снимка.
  const w = Math.min(film.width, film.height / 0.62);
  await page.touchscreen.tap(film.x + film.width / 2 + 0.09 * w, film.y + film.height / 2 - 0.09 * w * 0.62);
  await tap('film-check');
  await visible('film-next').waitFor();
  assert.equal(await visible('film-retry').count(), 0);
  await capture('03-xray.png');
  await page.emulateMedia({ colorScheme: 'light' });
  await tap('film-next');
  for (const n of [1, 2, 0]) await tap('lab-' + n);
  await tap('lab-check');
  await visible('lab-scale').waitFor();
  assert.match(await visible('lab-result').innerText(), /Все ответы за 17\s*мин/);
  await capture('04-lab.png');
}
