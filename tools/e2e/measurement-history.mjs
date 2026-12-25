// Доступ к результатам дня до решения. Сверяем с независимым расчётом
// окончательного разбора. Переходы выполняются только средствами интерфейса.
import assert from 'node:assert/strict';

export async function labImpact({ p, id, seen, show, words, wait, tap, shot, date, log, promptInView, order }) {
  const dx = 'cond.diabetes2_new';
  const change = 'shift-' + dx;
  const earlier = 'previous-' + dx;
  const sheet = id('ready-sheet');
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order'); await order('hba1c', 'гликированный'); await order('glucose_lab', 'глюкоза крови натощак');
  await tap('order-send', 1080);
  await tap('tab-ask'); await tap('exam-exam.ask_general'); await tap('exam-exam.ask_urinary');
  assert.match(await words('visit-pending'), /08:50.*09:35/);
  assert.equal(await seen('history-exam.hba1c'), 0);
  await tap('visit-wait', 940); await tap('ready-exam.glucose_lab');
  const time = await words('visit-clock');
  const first = await words(change);
  assert.match(first, /08:50.*23 % → 2 %/);
  assert.equal(await seen(earlier), 0);
  await promptInView(id(change), 'first-change');
  assert.match(await words('leader-at-result'), /COVID-19.*27 %/);
  await shot('glucose');
  await tap('more-changes');
  assert.match(await words('shift-cond.covid19'), /20 % → 27 %/);
  await tap('more-changes'); assert.equal(await seen('shift-cond.covid19'), 0);
  assert.equal(await words(change), first);
  await tap('ready-sheet-close');
  assert.equal(await words('visit-clock'), time);
  await p.reload(); await show('visit-pending');
  assert.equal(await words('visit-clock'), time);
  await tap('tab-card'); await tap('part-results');
  await tap('history-exam.glucose_lab');
  assert.equal(await words(change), first);
  assert.equal(await seen(earlier), 0);
  assert.match(await words('leader-at-result'), /COVID-19.*27 %/);
  await shot('restored-first');
  await tap('ready-sheet-close');
  await tap('visit-wait', 1100); await tap('ready-exam.hba1c');
  const second = await words(change);
  const prior = await words(earlier);
  assert.match(prior, /08:50.*Глюкоза крови натощак.*23 % → 2 %/);
  assert.match(second, /09:35.*2 % → 20 %/);
  await promptInView(id(change), 'second-change');
  await promptInView(id(earlier), 'first-again');
  assert.doesNotMatch(await sheet.innerText(), /На самом деле|[Вв]ерный диагноз/);
  assert.equal(await seen('visit-truth'), 0);
  const done = await words('visit-clock');
  assert.match(await words('leader-at-result'), /COVID-19.*22 %/);
  await promptInView(id('leader-at-result'), 'leader');
  await shot('both-steps'); await tap('more-changes');
  assert.match(await words('previous-cond.covid19'), /20 % → 27 %/);
  assert.match(await words('shift-cond.covid19'), /27 % → 22 %/);
  await shot('alternative');
  await tap('ready-sheet-close');
  await tap('history-exam.hba1c');
  assert.equal(await words(change), second);
  assert.equal(await seen('shift-cond.covid19'), 0);
  await tap('ready-sheet-close');
  assert.equal(await words('visit-clock'), done);
  await tap('tab-ask'); await tap('exam-exam.ask_complaints');
  await tap('visit-decide');
  assert(await id('decision-to-plan').isDisabled());
  await tap('dx-' + dx); await tap('decision-to-plan');
  await tap('setting-home'); await tap('tx-tx.lifestyle'); await tap('tx-tx.metformin');
  await tap('visit-finish'); await show('day-recap'); await wait(520);
  await tap('day-options', 870); await tap('goal-evidence'); await show('visit-path-sheet');
  const review = await words('visit-path-sheet');
  assert.match(review, /Глюкоза крови натощак.*23 → 2 %.*Гликированный гемоглобин.*2 → 20 %/);
  await shot('closed');
  log.samples.evidence = { first, second, prior, done, review: review.slice(0, 300) };
}

// До следующего касания требуем непустой портрет. В промежуточных кадрах
// допустим только явный индикатор. Контроль по числу цветов и площади рисунка.
export async function faces({ p, tap, shot, show, wait, log }) {
  const capture = async (root, name, count, action) => {
    await p.evaluate(root => {
      const history = [];
      const read = () => {
        const entries = [...document.querySelectorAll(root)].filter(el => el.getBoundingClientRect().width > 0);
        if (!entries.length) return;
        const rows = entries.map(el => {
          const canvas = el.querySelector('canvas');
          const loading = !!el.querySelector('[data-testid="portrait-progress"]');
          if (!canvas) return { loading, filled: false };
          const ctx = canvas.getContext('2d');
          if (!ctx) return { loading, filled: false };
          const { width, height } = canvas;
          const pixels = ctx.getImageData(0, 0, width, height).data;
          const colors = new Set();
          let ink = 0;
          for (let j = 0; j < pixels.length; j += 4) {
            if (pixels[j + 3] < 235) continue;
            ink++;
            colors.add((pixels[j] << 16) + (pixels[j + 1] << 8) + pixels[j + 2]);
          }
          const fraction = ink / (width * height);
          return { loading, filled: fraction > 0.5 && colors.size >= 20, fraction, colors: colors.size };
        });
        if (JSON.stringify(history.at(-1)) !== JSON.stringify(rows)) history.push(rows);
      };
      let frame;
      const next = () => { read(); frame = requestAnimationFrame(next); };
      frame = requestAnimationFrame(next);
      window.stopFaceCheck = () => { cancelAnimationFrame(frame); read(); return history; };
    }, root);
    await action();
    await p.locator(root).first().waitFor({ state: 'visible' });
    await shot(name + '-entry');
    await wait(950); await shot(name);
    const frames = await p.evaluate(() => window.stopFaceCheck());
    log.samples[name] = frames;
    assert(frames.length > 0);
    assert(frames.every(rows => rows.every(r => r.loading || r.filled)), name + ' есть пустой портрет');
    assert.equal(frames.at(-1).length, count);
    assert(frames.at(-1).every(r => r.filled && !r.loading), name + ' не появился рисунок');
  };
  await capture('[data-testid^="doctor-portrait-"]', 'six', 6, () => tap('accept-disclaimer', 0));
  await tap('doctor-portrait-2');
  await capture('[data-testid="menu-badge"]', 'menu', 1, () => tap('doctor-submit', 0));
  await capture('[data-testid="interview-patient"]', 'patient', 1, () => tap('menu-briefing', 0));
  await show('interview-topic-0');
  // После вопроса портрет остаётся на отдельной карточке сразу под ответом.
  await capture('[data-testid="interview-reply"] + div', 'answer', 1, () => tap('interview-topic-0', 0));
}
