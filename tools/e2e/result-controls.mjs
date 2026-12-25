// Первый показ результата. Состояние интерфейса сверяется с экранными
// пикселями, независимо от данных рисунка и отчёта приложения о готовности.
import assert from 'node:assert/strict';

export async function seeTape({ p, id, show, tap, words, wait, shot, date, log, promptInView }) {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order'); await tap('order-sec-rapid'); await tap('exam-exam.ecg');
  await tap('order-send');
  const inspect = async (control, name, root) => {
    const film = id(root).locator('[data-testid="result-ecg"]');
    await p.evaluate(root => {
      const samples = [];
      const read = () => {
        const el = document.querySelector('[data-testid="' + root + '"] [data-testid="result-ecg"]');
        if (!el) return;
        const labels = el.innerText.includes('V1');
        const status = el.querySelector('[data-testid="ecg-status"]')?.innerText;
        const copy = !!el.querySelector('[data-testid="ecg-copy"]');
        const top = el.getBoundingClientRect().top;
        if (samples.at(-1)?.labels !== labels || samples.at(-1)?.status !== status || samples.at(-1)?.copy !== copy) {
          samples.push({ step: samples.length + 1, labels, status, copy, top });
        }
      };
      const observer = new MutationObserver(read);
      observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
      window.ecgEvents = { samples, observer };
    }, root);
    await id(control).tap();
    await film.waitFor({ state: 'visible' });
    await shot(name + '-entry');
    const entry = await p.evaluate(() => window.ecgEvents.samples[0]);
    log.samples[name] = { entry };
    if (name === 'first') {
      assert.equal(entry?.labels, false, 'подписи раньше проверки ЭКГ');
      assert.match(entry.status, /Готовим ленту ЭКГ/);
    } else {
      assert.equal(entry?.copy, true, 'повторная подготовка проверенной ленты');
      assert.equal(await film.locator('canvas').count(), 0);
    }
    await film.getByText('V1', { exact: true }).waitFor({ state: 'visible' });
    await wait(950);
    const events = await p.evaluate(() => {
      window.ecgEvents.observer.disconnect();
      return window.ecgEvents.samples;
    });
    log.samples[name].events = events;
    assert(events.at(-1).labels);
    if (name === 'first') {
      assert(events.length >= 2);
      assert(events.every(e => !e.copy && Boolean(e.status) !== e.labels), 'неподписанная пауза');
    } else {
      assert(events.every(e => e.copy && !e.status), 'повторная подготовка ленты');
    }
    assert.equal(await film.locator('[data-testid="ecg-cover"]').count(), 0);
    await shot(name + '-ready');
    const box = await film.boundingBox();
    const region = await id(root === 'ready-sheet' ? root : 'pane-order').boundingBox();
    const top = Math.max(box.y, region.y), bottom = Math.min(box.y + box.height, region.y + region.height);
    assert(bottom - top >= 48, 'даже первая пара отведений не видна');
    const uri = 'data:image/png;base64,' + (await p.screenshot()).toString('base64');
    const ink = await p.evaluate(async ({ uri, box, top, bottom }) => {
      const image = new Image();
      image.src = uri;
      await image.decode();
      const t = document.createElement('canvas');
      t.width = image.width; t.height = image.height;
      const ctx = t.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, t.width, t.height).data;
      let grid = 0, trace = 0;
      const columns = new Set();
      for (let y = Math.ceil(top + 2); y < Math.min(t.height, bottom - 2); y++) {
        for (let x = Math.ceil(box.x + 3); x < box.x + box.width - 3; x++) {
          const i = 4 * (y * t.width + x);
          if (pixels[i] >= 193 && pixels[i] - pixels[i + 1] > 25 && pixels[i] - pixels[i + 2] > 25) grid++;
          if (pixels[i] < 159 && pixels[i + 1] < 167 && pixels[i + 2] < 168) {
            trace++;
            columns.add(x);
          }
        }
      }
      return { grid, trace, columns: columns.size, width: box.width, visible: bottom - top };
    }, { uri, box, top, bottom });
    log.samples[name].ink = ink;
    assert(ink.grid > 120 && ink.trace > 85 && ink.columns > ink.width * 0.43, JSON.stringify(ink));
  };
  await inspect('visit-wait', 'first', 'done-exam.ecg');
  await show('ready-exam.ecg');
  assert.match(await words('ready-exam.ecg'), /Протокол ЭКГ получен/);
  assert.doesNotMatch(await words('ready-exam.ecg'), /Готово/);
  await promptInView(id('ready-exam.ecg'), 'open');
  const clock = await words('visit-clock');
  for (const name of ['from-alert', 'reopen']) {
    await inspect('ready-exam.ecg', name, 'ready-sheet');
    await tap('ready-sheet-close');
    assert.equal(await words('visit-clock'), clock);
  }
  assert.deepEqual(log.samples['from-alert'].ink, log.samples.reopen.ink);
  if (process.argv.includes('--lost-tape')) {
    // Ошибка декодирования одной локальной копии в RN Web. Холст и данные не подменяем.
    await p.evaluate(() => {
      const Original = window.Image;
      window.Image = class extends Original {
        get src() { return super.src; }
        set src(value) {
          if (value.startsWith('data:image/png;base64,') && value.length > 15000) {
            window.Image = Original;
            window.copyFailed = true;
            this.dispatchEvent(new Event('error'));
          } else super.src = value;
        }
      };
    });
    await tap('ready-exam.ecg');
    const film = id('ready-sheet').locator('[data-testid="result-ecg"]');
    await film.getByText('V1', { exact: true }).waitFor({ state: 'visible' });
    assert.equal(await p.evaluate(() => window.copyFailed), true);
    assert.equal(await film.locator('[data-testid="ecg-copy"]').count(), 0);
    assert.equal(await film.locator('canvas').count(), 1);
    await shot('recovered');
    await tap('ready-sheet-close');
    await inspect('ready-exam.ecg', 'restored', 'ready-sheet');
    assert.deepEqual(log.samples.reopen.ink, log.samples.restored.ink);
    await tap('ready-sheet-close');
    assert.equal(await words('visit-clock'), clock);
  }
}

export async function markEdge({ id, show, seen, tap, words, wait, shot, date, log, promptInView }) {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order'); await tap('order-sec-lab');
  await tap('exam-exam.ferritin'); await tap('exam-exam.cbc'); await tap('order-send', 1200);
  const clock = await words('visit-clock');
  const times = await words('visit-pending');
  const row = id('exam-exam.tsh');
  const panel = id('pane-order');
  const place = async (edge, label) => {
    await panel.evaluate((node, edge) => {
      const rect = node.querySelector('[data-testid="exam-exam.tsh"]').getBoundingClientRect();
      const pane = node.getBoundingClientRect();
      node.scrollTop += edge ? rect.bottom - pane.bottom + 6 : rect.top - pane.top - 16;
    }, edge);
    await wait(550);
    await promptInView(row, label);
    await shot(label);
    return (await row.boundingBox()).y;
  };
  await place(true, 'bottom');
  await tap('exam-exam.tsh', 1060); await show('order-bar');
  await shot('marked');
  assert.equal(await row.getAttribute('aria-checked'), 'true');
  await promptInView(row, 'after');
  assert.equal(await words('visit-clock'), clock);
  assert.equal(await words('visit-pending'), times);
  await tap('exam-exam.tsh');
  assert.equal(await seen('order-bar'), 0);
  const y = await place(false, 'top');
  await tap('exam-exam.tsh', 1080);
  await promptInView(row, 'kept');
  const moved = Math.abs(y - (await row.boundingBox()).y);
  log.samples.moved = moved;
  assert(moved <= 1, 'отметка сдвинула видимую строку');
  await shot('kept');
  await tap('order-send', 1000);
  const after = await words('visit-clock');
  assert.match(after, /08:15.*1 250/);
  await promptInView(id('stamp-exam.tsh'), 'sent');
}
