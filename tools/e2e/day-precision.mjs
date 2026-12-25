// Пробы игрока 9.2 на базе 88. Сравниваем интерфейс до решения
// с фактическим разбором. Модель и скрытый ответ стенду не нужны.
import assert from 'node:assert/strict';

export async function exactDecision({ id, show, seen, words, wait, tap, shot, date, order, log, promptInView, large }) {
  const ask = async (...steps) => {
    for (const step of steps) await tap('exam-exam.ask_' + step, 820);
  };
  const dx = 'cond.diabetes2_new';
  const decide = async (tag, percent, grade) => {
    const clock = await words('visit-clock');
    assert((await words('likely-open')).includes(percent + ' %'));
    await tap('visit-decide');
    assert(await id('decision-to-plan').isDisabled());
    assert.equal(await seen('visit-truth'), 0);
    const item = 'hint-' + dx;
    const hint = await words(item);
    assert(hint.includes('Доводы ' + grade + ' · ' + percent + ' %'), hint);
    if (tag === 'above') {
      assert.match(await words('decision-goal'), /B.*50 %/);
      await promptInView(id('decision-goal'), 'target');
    }
    await promptInView(id(item), tag + '-item');
    await shot(tag + '-choices');
    await tap(item);
    const selected = await words('decision-to-plan');
    assert(selected.includes('Сахарный диабет') && selected.includes(percent + ' %'));
    await promptInView(id(item), tag + '-selection');
    await promptInView(id('decision-to-plan'), tag + '-chosen');
    await shot(tag + '-selected');
    await tap('decision-to-plan');
    const preview = await words('decision-estimate');
    assert.equal(preview, 'Доводы ' + grade + ' · ' + percent + ' %');
    assert.equal(await seen('visit-truth'), 0);
    if (tag === 'above') assert.match(await words('decision-goal'), /B.*50 %/);
    await promptInView(id('decision-estimate'), tag + '-estimate');
    await shot(tag + '-plan');
    await tap('decision-change'); assert.equal(await words('decision-to-plan'), selected);
    await tap('decision-to-plan'); await tap('setting-home');
    await tap('tx-tx.lifestyle'); await tap('tx-tx.metformin');
    await tap('visit-finish'); await show('day-recap'); await wait(450);
    const summary = await words('summary-support');
    assert(summary.startsWith(preview), summary + ' ≠ ' + preview);
    const result = await words('attempt-now');
    assert(result.includes(grade + ' · ' + percent + ' %'));
    log.samples[tag] = { clock, hint, selected, preview, summary, result };
    await shot(tag + '-score');
    await tap('day-options', 850);
  };
  await tap('menu-daily'); await tap('daily-' + date);
  await ask('onset', 'tick', 'general', 'complaints');
  await tap('tab-examine'); await tap('body-bedside');
  await tap('exam-exam.vitals'); await tap('exam-exam.glucometer');
  await tap('tab-order'); await order('ecg', 'экг'); await order('cbc', 'общий анализ крови');
  await tap('order-timing');
  assert.match(await words('preview-first'), /08:36/);
  assert.match(await words('preview-last'), /09:11/);
  await tap('preview-first-exam.cbc');
  assert.match(await words('preview-first'), /08:41/);
  assert.match(await words('preview-last'), /09:01/);
  await tap('preview-apply');
  await tap('order-send', 980);
  assert.match(await words('visit-pending'), /08:41.*09:01/);
  await tap('tab-ask'); await ask('chest_pain');
  const help = 'reply-hint-exam.ask_chest_pain';
  await promptInView(id(help), 'check-first');
  await shot('before-ecg');
  await tap('visit-wait', 1100); await show('ready-exam.ecg');
  await promptInView(id(help), 'check-with-banner');
  await shot('arrived');
  await tap('ready-exam.ecg');
  await id('ready-sheet').getByText('V1', { exact: true }).waitFor({ state: 'visible' });
  const arrived = await words('visit-clock');
  await tap('ready-sheet-close', 950);
  assert.equal(await seen('ready-exam.ecg'), 0);
  assert.equal(await words('visit-clock'), arrived);
  assert.match(await words('visit-pending'), /09:01/);
  await promptInView(id(help), 'check-after');
  if (!large) await promptInView(id('more-exam.ask_chest_pain'), 'whole-reply');
  await shot('returned');
  await tap(help); await show('reply-source'); await tap('reply-sheet-close');
  await tap('visit-wait', 830); await tap('ready-exam.cbc'); await tap('ready-sheet-close');
  await ask('back');
  await tap('likely-open'); await tap('likely-ask-exam.ask_abdomen');
  assert.match(await words('comparison-' + dx), /→ 48 %/);
  await shot('compared');
  await tap('likely-sheet-close');
  await decide('below', 48, 'C');
  await tap('goal-grade-choice');
  assert.match(await words('goal-target'), /B.*50 %/);
  await tap('daily-replay');
  await ask('onset', 'complaints', 'general', 'abdomen');
  await decide('above', 52, 'B');
  assert.equal(await words('goal-result'), 'Цель достигнута');
  assert.match(await words('goal-previous'), /B.*50 %/);
  assert.match(await words('summary-credit'), /A/);
}


// Свернуть прочитанное сообщение в беседе можно только при единственном ответе.
export async function twoAlerts({ tap, id, order, date, shot, words, show, log }) {
  await tap('menu-daily'); await tap('daily-' + date); await tap('exam-exam.ask_general');
  await tap('tab-order');
  await order('sputum_afb', 'мокрота на кислотоустойчивые'); await order('xray_chest', 'рентген грудной');
  await order('cbc', 'общий анализ крови'); await tap('order-send'); await tap('tab-ask');
  await tap('visit-wait', 860); await show('ready-exam.xray_chest');
  await tap('visit-wait', 860); await show('ready-exam.sputum_afb'); await show('ready-exam.cbc');
  const clock = await words('visit-clock');
  await shot('pair');
  await tap('ready-exam.sputum_afb'); await show('ready-sheet');
  const first = await words('ready-sheet');
  await tap('ready-sheet-close'); await show('ready-exam.cbc');
  await shot('one-remains');
  await tap('ready-exam.cbc');
  assert.match(await words('ready-sheet'), /Общий анализ крови.*Лейкоциты/);
  assert.notEqual(await words('ready-sheet'), first);
  await tap('ready-sheet-close'); await tap('meanwhile-close');
  assert.equal(await id('ready-exam.cbc').count(), 0);
  assert.equal(await words('visit-clock'), clock);
  log.samples.pair = { clock, first: first.slice(0, 80) };
}

export async function sampleOrder({ p, id, show, seen, tap, wait, shot, words, log, promptInView }) {
  const row = 'lab-order';
  const sample = i => 'lab-' + i;
  const title = i => ['Анна', 'Борис', 'Вера'][i];
  const centers = async () => Promise.all([0, 1, 2].map(i => id(sample(i)).evaluate(el => {
    const box = el.getBoundingClientRect();
    return [el.offsetTop, box.height];
  })));
  const check = async (list, tag) => {
    const expected = list.map(title).join(' → ');
    if (list.length) {
      assert.equal(await words(row), expected);
      await promptInView(id(row), tag);
      await promptInView(id('lab-total'), tag + '-total');
      const forecast = await words('lab-forecast');
      assert(forecast.includes(await words('lab-total')));
    } else assert.equal(await seen(row), 0);
    const positions = await centers();
    log.samples[tag + '-order'] = { sequence: expected, positions };
    const start = log.samples['start-order'].positions;
    assert.deepEqual(positions, start, 'строки проб сдвинулись');
    for (let i = 0; i < 3; i++) {
      assert(positions[i][1] >= 48);
      const name = await words(sample(i));
      assert(name.startsWith(list.includes(i) ? (list.indexOf(i) + 1) + '. ' + title(i) : title(i)));
    }
    await shot(tag);
  };
  await tap('menu-briefing'); await tap('interview-topic-0'); await tap('interview-guess-1');
  await tap('interview-next'); await show('film-ready'); await tap('film-show'); await tap('film-next');
  await check([], 'start');
  for (const i of [0, 1, 2]) await tap(sample(i));
  await check([0, 1, 2], 'slow');
  assert.match(await words('lab-forecast'), /21 мин/);
  for (let i = 0; i < 3; i++) await tap('lab-undo');
  await check([], 'reset');
  assert(await id('lab-check').isDisabled());
  for (const i of [1, 2, 0]) await tap(sample(i));
  await check([1, 2, 0], 'swift');
  await tap('lab-undo'); await check([1, 2], 'undo');
  await p.reload(); await show('lab-1'); await wait(450);
  await check([1, 2], 'resumed');
  await tap(sample(0)); await check([1, 2, 0], 'planned');
  assert.match(await words('lab-forecast'), /17 мин/);
  await tap('lab-check', 820);
  await show('lab-scale');
  const result = (await p.locator('body').innerText()).replace(/\s+/g, ' ');
  assert.match(result, /1\. Борис.*2\. Вера.*3\. Анна/);
  assert.match(await words('lab-result'), /17 мин/);
  await shot('timeline');

  // На второй «Летучке» первой идёт плёнка. Доходим до третьей,
  // где у Бориса доставка на шестой минуте, без подстановки сохранения.
  await tap('lab-next'); await tap('briefing-again'); await show('film-ready');
  await tap('film-show'); await tap('film-next');
  for (const i of [0, 1, 2]) await tap(sample(i));
  await tap('lab-check'); await tap('lab-next'); await tap('interview-topic-0');
  await tap('interview-guess-0'); await tap('interview-next'); await tap('briefing-again');
  await show('lab-0');
  const start = await centers();
  await tap(sample(0));
  assert.match(await words(sample(0)), /Ожидание · 6 мин/);
  assert.equal(await words(row), 'Борис');
  await shot('late');
  await tap('lab-undo');
  for (const i of [1, 0, 2]) await tap(sample(i));
  assert.equal(await words(row), 'Вера → Борис → Глеб');
  assert.equal(await words('lab-total'), '22 мин');
  assert.doesNotMatch(await words(sample(0)), /Ожидание/);
  assert.deepEqual(await centers(), start);
  await promptInView(id(row), 'third-order');
  await shot('reordered');
  await tap('lab-check');
  assert.match(await words('lab-result'), /22 мин/);
}
