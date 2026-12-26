// Игрок 8.3. После ЭКГ управление разделом остаётся у врача. В другой
// попытке известный диагноз можно отыскать, но экономии для зачёта мало.
import assert from 'node:assert/strict';

// Свежая запись должна открыться сама ровно один раз.
// Лента не мешает отметить другое обследование и остаётся доступна через уведомление.
export async function foldNew({ p, id, show, seen, tap, words, wait, shot, date, log, promptInView }) {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order'); await tap('order-sec-rapid'); await tap('exam-exam.ecg');
  await tap('order-send'); await tap('visit-wait', 1150);
  const head = id('order-sec-rapid');
  const open = () => head.getAttribute('aria-expanded');
  await show('ready-exam.ecg');
  const clock = await words('visit-clock');
  assert.equal(await open(), 'true');
  await shot('fresh');
  await tap('order-sec-rapid');
  await shot('collapsed');
  await promptInView(id('order-sec-lab'), 'lab');
  assert.equal(await open(), 'false');
  assert.equal(await seen('done-exam.ecg'), 0);
  await tap('ready-exam.ecg');
  await id('ready-sheet').getByText('V1', { exact: true }).waitFor({ state: 'visible' });
  await tap('ready-sheet-close');
  assert.equal(await open(), 'false');
  await tap('tab-ask'); await tap('tab-order');
  assert.equal(await open(), 'false');
  await tap('order-sec-rapid');
  assert.equal(await open(), 'true');
  await show('done-exam.ecg');
  await tap('meanwhile-close');
  const r = await head.boundingBox();
  await p.touchscreen.tap(r.x + r.width - 17, r.y + r.height / 2);
  await wait(640);
  assert.equal(await open(), 'false');
  assert.equal(await words('visit-clock'), clock);
  await shot('again');
  // Ещё одно исследование из того же раздела. Поиск не меняет сворачивание.
  await id('order-search').fill('ТЕСТ-полоска');
  await tap('exam-exam.urine_dipstick');
  await id('order-search').fill('');
  await wait(400);
  assert.equal(await open(), 'false');
  assert.match(await words('order-sec-rapid'), /отмечено 1/);
  assert.equal(await words('visit-clock'), clock);
  await tap('order-send');
  assert.equal(await open(), 'false');
  await tap('visit-wait', 1100);
  await show('done-exam.urine_dipstick');
  assert.equal(await open(), 'true');
  await tap('order-sec-rapid');
  assert.equal(await open(), 'false');
  log.samples.clocks = [clock, await words('visit-clock')];
  assert.match(log.samples.clocks[1], /08:25.*500/);
  await shot('next');
}

export async function earnedGoal({ p, id, show, seen, tap, words, wait, shot, order, date, log, promptInView }) {
  const diagnosis = 'cond.diabetes2_new';
  const dx = 'dx-' + diagnosis;
  const radio = p.locator('[role="radio"][aria-checked="true"]:visible');
  const money = process.argv.includes('--save-money');
  const aim = money ? 'goal-money' : 'goal-time';
  const ask = async (...keys) => {
    for (const key of keys) await tap('exam-exam.ask_' + key);
  };
  const evidence = async (label, reason, resource) => {
    await tap(aim);
    const target = await words('goal-target');
    assert.match(target, reason);
    assert.match(target, resource);
    await id('goal-target').evaluate(el => el.scrollIntoView({ block: 'center' }));
    await wait(350); await shot(label);
    await tap('daily-replay');
    await show('retry-objective');
    assert.equal(await words('retry-objective'), target);
    await promptInView(id('retry-objective'), label);
  };
  const decide = async (label, extra) => {
    await tap('decision-to-plan');
    await tap('setting-home');
    await tap('tx-tx.lifestyle');
    if (extra) await tap('tx-tx.metformin');
    await tap('visit-finish'); await show('day-recap'); await wait(550);
    await promptInView(id('day-options'), label + '-button');
    await shot(label + '-top');
    await tap('day-options', 990);
    const visit = await words('attempt-now');
    const credit = await words('summary-credit');
    const outcome = await words('visit-overall');
    const result = await seen('goal-result') ? await words('goal-result') : '';
    log.samples[label] = { visit, credit, outcome, result };
    assert.match(credit, /A/);
    if (result) {
      await id('goal-result').evaluate(el => el.scrollIntoView({ block: 'center' }));
      await wait(380);
      await promptInView(id('goal-result'), label + '-result');
      await promptInView(id('goal-previous'), label + '-required');
      await shot(label + '-goal');
    }
    return log.samples[label];
  };
  await tap('menu-daily'); await tap('daily-' + date);
  await ask('onset', 'complaints', 'chest_pain');
  await tap('tab-examine'); await tap('body-whole'); await tap('exam-exam.general_exam');
  await tap('body-close'); await tap('body-neck'); await tap('exam-exam.thyroid_palpation');
  await tap('tab-ask'); await ask('general');
  await tap('tab-examine'); await tap('body-bedside');
  await tap('exam-exam.glucometer'); await tap('exam-exam.vitals');
  await tap('tab-order'); await tap('order-sec-rapid'); await tap('exam-exam.ecg'); await tap('order-send');
  await tap('tab-ask'); await ask('abdomen'); await tap('visit-wait');
  await tap('tab-order'); await order('cbc', 'общий анализ крови'); await tap('order-send'); await tap('visit-wait');
  await tap('tab-ask'); await ask('back');
  await tap('visit-decide'); await tap(dx);
  const first = await decide('first', false);
  assert.match(first.visit, /89 мин.*800.*C · 41 %/);
  await evidence('economy', /не ниже C .*25 %/, money ? /800/ : /89 мин/);
  await tap('tab-order'); await order('glucose_lab', 'глюкоза крови натощак'); await tap('order-send');
  await tap('tab-ask'); await ask('general', 'urinary'); await tap('visit-wait');
  await ask('abdomen', 'complaints');
  assert.match(await words('visit-clock'), /08:51.*150/);
  await tap('visit-decide');
  assert.equal(await seen('hint-' + diagnosis), 0);
  const input = id('dx-search');
  await promptInView(input, 'search');
  assert((await input.boundingBox()).height >= 48);
  await input.fill('никаких совпадений');
  await show('dx-empty');
  assert(await id('decision-to-plan').isDisabled());
  await promptInView(id('dx-clear'), 'clear');
  await shot('empty');
  await tap('dx-clear');
  assert.equal(await input.inputValue(), '');
  const query = '2  ДИАБет сах';
  await input.fill(query);
  await show(dx); await wait(600);
  await promptInView(id(dx), 'match');
  assert.equal(await p.locator('[role="radio"]:visible').count(), 1);
  assert.equal(await radio.count(), 0);
  await shot('match');
  await tap(dx);
  assert.equal(await radio.count(), 1);
  assert.match(await words('decision-to-plan'), /Сахарный диабет/);
  await promptInView(id('decision-to-plan'), 'selected');
  await shot('selected');
  await tap(dx + '-info'); await tap('term-sheet-close');
  assert.equal(await input.inputValue(), query);
  await tap('decision-to-plan');
  assert.equal(await id('tx-search').inputValue(), '');
  await tap('decision-change');
  assert.equal(await input.inputValue(), query);
  await tap('dx-clear');
  assert.equal(await radio.count(), 1);
  assert.match(await words('decision-to-plan'), /Сахарный диабет/);
  const short = await decide('weak', true);
  assert.equal(short.outcome, 'A');
  assert.match(short.visit, /51 мин.*150.*D · 8 %/);
  assert.match(await words('day-options'), /не хватило доводов/i);
  assert.match(await words('goal-previous'), /не ниже C .*25 %/);
  assert.match(short.result, /не засчитана.*доводов/);
  await evidence('again', /не ниже C .*25 %/, money ? /150/ : /51 мин/);
  // Один вопрос даёт 23 %. Со вторым (о начале болезни) получаем 26 %.
  await ask('onset', 'general'); await tap('visit-decide');
  await tap(dx);
  const earned = await decide('earned', true);
  assert.match(earned.visit, /4 мин.*0 ₽.*C · 26 %/);
  assert.equal(earned.result, 'Цель достигнута');
}
