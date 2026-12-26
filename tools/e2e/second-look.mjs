// Первый выбор и повтор из проверки 9.1. Основание для просмотра
// спорных слов — только то, что уже сказано игроку.
import assert from 'node:assert/strict';

export async function compareStory({ p, id, show, seen, words, wait, tap, shot, date, order, log, promptInView }) {
  const ask = async (...keys) => {
    for (const key of keys) await tap('exam-exam.ask_' + key, 840);
  };
  const frame = async (test, name) => {
    await id(test).evaluate(node => node.scrollIntoView({ block: 'center' }));
    await wait(460); await shot(name);
  };
  await tap('menu-daily'); await tap('daily-' + date);
  await ask('onset', 'complaints');
  assert.doesNotMatch(await words('more-exam.ask_complaints'), /Как сверить ответ/);
  await ask('chest_pain');
  const before = await words('visit-clock');
  const reply = 'more-exam.ask_chest_pain';
  const pair = /Ответы расходятся.*втором пролёте.*Боли за грудиной при нагрузке нет/;
  await shot('story');
  assert.match(await words(reply), pair);
  await promptInView(id('reply-hint-exam.ask_chest_pain'), 'entry');
  assert.match(await words(reply), /Как сверить ответ/);
  await tap(reply);
  await shot('explained');
  await promptInView(id('reply-board'), 'to-board');
  assert((await id('reply-board').boundingBox()).height >= 48);
  assert.match(await words('reply-source'), /Со слов пациента.*ошибаться.*учитывает обе фразы.*гипотезам/i);
  assert.match(await words('reply-subject'), pair);
  const rows = ['detail-hx.angina_low_threshold', 'detail-sym.chest_pain_exertion'];
  for (const key of rows) await promptInView(id(key), key);
  const weights = await Promise.all(rows.map(key => id(key).evaluate(node => {
    const s = getComputedStyle(node.firstElementChild);
    return [s.fontWeight, s.color];
  })));
  assert.deepEqual(weights[0], weights[1]);
  await tap(rows[0]);
  assert.match(await words('reply-help'), /не подтверждает диагноз/);
  assert.doesNotMatch(await words('reply-help'), /кальциевых каналов/);
  await frame('reply-help', 'caution');
  await tap('reply-article');
  assert.match(await words('reply-help'), /кальциевых каналов/);
  await frame('reply-help', 'article');
  await tap('reply-article');
  await tap('reply-board'); await show('differential');
  assert.equal(await seen('reply-sheet'), 0);
  assert.equal(await words('visit-clock'), before);
  assert.equal(await seen('hyp-sheet'), 0);
  await wait(960);
  await shot('board');
  await promptInView(id('hyp-add'), 'can-add');
  await tap('hyp-add'); await id('hyp-search').fill('стабильная стенокардия');
  await tap('hyp-pick-cond.angina_stable'); await tap('hyp-add-sheet-close');
  await tap('hyp-cond.angina_stable');
  await show('hyp-confirm');
  const evidence = [await words('hyp-pro'), await words('hyp-con')];
  assert.match(evidence.join(' '), /пациента|уточнении/);
  assert(await p.locator('[data-testid="hyp-pro"] [data-testid="ic-unknown"],[data-testid="hyp-con"] [data-testid="ic-unknown"]').count() > 0);
  await shot('reasons');
  await frame('hyp-confirm', 'check');
  await tap('hyp-sheet-close');
  await tap('tab-ask');
  assert.equal(await words('visit-clock'), before);
  assert.match(await words(reply), pair);
  await tap('visit-decide');
  assert(await id('decision-to-plan').isDisabled(), 'чтение пояснения уже выбрало диагноз');
  await tap('row-cond.angina_stable'); await tap('decision-to-plan');
  await tap('setting-home'); await tap('visit-finish'); await show('day-recap'); await wait(480);
  await tap('day-options', 880);
  assert.match(await words('goal-target'), /верный диагноз/);
  await tap('daily-replay');
  await tap('tab-order');
  await order('hba1c', 'гликированный'); await order('glucose_lab', 'глюкоза крови натощак');
  await order('urine_dipstick', 'тест-полоска'); await tap('order-send');
  await tap('tab-ask'); await ask('general', 'complaints');
  await tap('visit-wait'); await tap('visit-wait');
  await tap('visit-decide'); await tap('dx-cond.diabetes2_new'); await tap('decision-to-plan');
  await tap('setting-home'); await tap('tx-tx.lifestyle'); await tap('tx-tx.metformin');
  await tap('visit-finish'); await show('day-recap'); await wait(500);
  await shot('new-score'); await tap('day-options', 980);
  const now = await words('attempt-now');
  assert.match(now, /95 мин.*750.*D · 24 %/);
  assert.equal(await words('goal-result'), 'Цель достигнута');
  assert.match(await words('goal-previous'), /верный диагноз/i);
  const one = await words('goal-target');
  assert.match(one, /C.*25 %/);
  assert.equal(await seen('goal-more-choice'), 0);
  assert.equal(await seen('goal-grade-choice'), 0);
  await frame('goal-target', 'one-goal');
  await tap('goal-time'); await tap('goal-support');
  assert.equal(await words('goal-target'), one);
  await tap('daily-replay'); await show('retry-objective');
  assert.equal(await words('retry-objective'), one);
  log.samples.reading = { before, weights, evidence, now, one };
}

export async function farRows({ id, show, words, wait, tap, shot, date, promptInView, log }) {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order'); await tap('order-sec-lab');
  await tap('exam-exam.cbc'); await tap('exam-exam.ferritin', 1050);
  const pane = id('pane-order');
  const y = () => pane.evaluate(node => node.scrollTop);
  // Полностью видимая последняя строка. Не прокручивать к ней после действия.
  await id('exam-exam.ferritin').evaluate(node => {
    const p = node.closest('[data-testid="pane-order"]');
    p.scrollTop += node.getBoundingClientRect().top - p.getBoundingClientRect().top - 94;
  });
  await wait(540);
  await promptInView(id('exam-exam.ferritin'), 'visible');
  await shot('two-orders');
  const initial = await y();
  await tap('order-send', 1190);
  const after = await y();
  await shot('last-stamp');
  await promptInView(id('stamp-exam.ferritin'), 'kept');
  // В нормальном положении списка видна только одна из этих двух далёких строк.
  const first = await id('stamp-exam.cbc').boundingBox();
  assert(first.y + first.height < (await pane.boundingBox()).y);
  const clock = await words('visit-clock');
  assert.match(clock, /08:10.*800/);
  await tap('visit-pending');
  const list = await words('pending-times');
  assert.match(list, /08:45.*Общий анализ крови.*10:10.*Ферритин/);
  await shot('both-deadlines');
  await tap('pending-times-close'); await wait(450);
  const returned = await y();
  assert(Math.abs(returned - after) <= 1);
  await promptInView(id('stamp-exam.ferritin'), 'back');
  assert.equal(await words('visit-clock'), clock);
  await tap('tab-card'); await tap('tab-order', 720);
  await show('stamp-exam.ferritin');
  await promptInView(id('stamp-exam.ferritin'), 'tab');
  assert.equal(await words('visit-clock'), clock);
  log.samples.selection = { initial, after, returned, list, clock };
}
