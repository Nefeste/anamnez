// Сценарии 25 декабря. Шаги соответствуют наблюдениям в двух разных
// партиях 24 декабря, управляем только открытыми игроку действиями.
import assert from 'node:assert/strict';

export async function twoVisits({ id, show, seen, tap, words, wait, shot, order, date, log, promptInView }) {
  const ask = async (...list) => {
    for (const key of list) await tap('exam-exam.ask_' + key);
  };
  const plan = async (both, tag) => {
    await tap('visit-decide'); await tap('dx-cond.diabetes2_new'); await tap('decision-to-plan');
    await tap('setting-home'); await tap('tx-tx.lifestyle');
    if (both) await tap('tx-tx.metformin');
    assert.equal(await seen('care-compare'), 0);
    await tap('visit-finish'); await show('day-recap'); await wait(550);
    await shot(tag + '-score');
    for (const control of ['summary-overall', 'summary-treatment', 'summary-support', 'day-options', 'summary-credit']) {
      assert.equal(await seen(control), 1, control);
      await promptInView(id(control), tag + '-' + control);
    }
    const points = await words('summary-points');
    await promptInView(id('summary-points'), tag + '-points');
    // У первого длинного пути B за бережливость, у остальных A.
    assert.match(points, tag === 'first' ? /24 из 27.*A от 23.*доводы 1 из 3/
      : tag === 'second' ? /25 из 27.*A от 23.*доводы 1 из 3/ : /26 из 27.*A от 23.*доводы 2 из 3/);
    const outcome = await words('visit-outcome');
    assert.equal(await words('visit-overall'), 'A');
    assert.match(await words('summary-credit'), /A/);
    if (tag === 'second' || tag === 'third') await promptInView(id('summary-change'), tag + '-gain');
    else assert.equal(await seen('summary-change'), 0, 'время и сумма не изменились или сравнения ещё нет');
    const attempt = await words('attempt-now');
    await tap('day-options', 900);
    await promptInView(id('attempt-now'), tag + '-results');
    await shot(tag + '-attempts');
    const action = await words('summary-support');
    log.samples[tag] = { outcome, attempt, action, points };
    return { attempt, outcome, action };
  };
  await tap('menu-daily'); await tap('daily-' + date);
  await ask('onset', 'complaints', 'chest_pain');
  await tap('tab-order');
  await order('ferritin', 'ферритин'); await order('cbc', 'общий анализ крови'); await tap('order-send');
  await tap('tab-examine'); await tap('body-whole'); await tap('exam-exam.general_exam');
  await tap('tab-order'); await order('tsh', 'ттг'); await order('ft4', 'свободный'); await tap('order-send');
  for (let i = 0; i < 4; i++) await tap('visit-wait');
  await tap('tab-ask'); await ask('general');
  await tap('tab-examine'); await tap('body-bedside'); await tap('exam-exam.glucometer'); await tap('exam-exam.vitals');
  await tap('tab-order'); await order('ecg', 'экг'); await tap('order-send'); await tap('visit-wait');
  await tap('tab-ask'); await ask('urinary', 'back', 'abdomen');
  const a = await plan(false, 'first');
  assert.match(a.attempt, /187 мин.*2 150.*C · 44 %/);
  assert.match(a.action, /C.*44 %.*B.*50 %/);
  assert.equal(await seen('care-compare'), 0);
  assert.equal(await id('goal-grade-choice').getAttribute('aria-checked'), 'false');
  assert.match(await words('goal-grade-choice'), /B.*50 %/);
  assert.equal(await id('goal-grade-choice').getAttribute('role'), 'radio');
  assert.match(await words('goal-target'), /выше 44 %/);
  await tap('daily-to-list'); await tap('daily-' + date);
  assert.equal(await seen('retry-objective'), 0);
  await tap('tab-order'); await order('hba1c', 'гликированный'); await order('glucose_lab', 'глюкоза крови натощак');
  await tap('order-send'); await tap('tab-ask'); await ask('general');
  await tap('visit-wait'); await tap('visit-wait'); await ask('complaints', 'abdomen');
  const b = await plan(true, 'second');
  assert.match(b.attempt, /101 мин.*650.*C · 45 %/);
  assert.match(b.action, /C.*45 %.*B.*50 %/);
  assert.equal((await words('attempt-then')).replace('Прошлая', 'Сейчас'), a.attempt);
  assert.match(await words('summary-change'), /86 мин быстрее.*1 500/);
  assert.equal(await words('attempt-change'), await words('summary-change'));
  assert.notEqual(a.outcome, b.outcome);
  assert((await words('care-then')).includes(a.outcome));
  assert((await words('care-now')).includes(b.outcome));
  assert.match(await words('care-compare'), /Дома.*Добавили · Метформин.*Прошлая.*Сейчас/i);
  assert.equal(await seen('care-drop'), 0);
  assert.equal(await seen('goal-result'), 0);
  const frame = async (test, name) => {
    await id(test).evaluate(e => e.scrollIntoView({ block: 'center' }));
    await wait(470); await shot(name);
  };
  await frame('care-compare', 'plans');
  await promptInView(id('care-compare'), 'outcomes');
  await tap('goal-grade-choice');
  const objective = await words('goal-target');
  assert.match(objective, /B.*50 %/);
  assert.equal(await id('goal-grade-choice').getAttribute('aria-checked'), 'true');
  assert((await id('goal-grade-choice').boundingBox()).height >= 48);
  await tap('goal-time'); assert.match(await words('goal-target'), /101 мин/);
  await tap('goal-support'); assert.equal(await words('goal-target'), objective);
  await tap('goal-grade-choice'); assert.equal(await words('goal-target'), objective);
  await tap('goal-more-choice'); assert.match(await words('goal-target'), /выше 45 %/);
  assert.equal(await id('goal-more-choice').getAttribute('aria-checked'), 'true');
  assert.equal(await id('goal-grade-choice').getAttribute('aria-checked'), 'false');
  await tap('goal-grade-choice'); await frame('goal-grade-choice', 'choice');
  await tap('daily-replay'); await show('retry-objective');
  assert.equal(await words('retry-objective'), objective);
  await promptInView(id('retry-objective'), 'objective');
  await shot('objective');
  await tap('tab-order'); await order('hba1c', 'гликированный'); await tap('order-send');
  await tap('tab-ask'); await ask('general'); await tap('visit-wait');
  const c = await plan(true, 'third');
  assert.match(c.attempt, /95 мин.*500.*B · 74 %/);
  assert.match(c.action, /B.*74 %.*A.*75 %/);
  assert.match(await words('care-same'), /Назначения те же/);
  assert.equal(await seen('care-add'), 0);
  assert.equal(await words('goal-result'), 'Цель достигнута');
  assert.match(await words('goal-previous'), /B.*50 %/);
  // 74 % → 75 % и «до A» — одна и та же цель.
  assert.match(await words('goal-target'), /A.*75 %/);
  assert.equal(await seen('goal-more-choice'), 0);
  assert.equal(await seen('goal-grade-choice'), 0);
  await frame('goal-result', 'met');
  await tap('goal-time'); await tap('goal-support');
  assert.match(await words('goal-target'), /A.*75 %/);
  await frame('goal-target', 'single');
  await tap('daily-replay'); await tap('tab-order'); await order('hba1c', 'гликированный'); await tap('order-send');
  await tap('tab-ask'); await ask('general'); await tap('visit-wait');
  await plan(false, 'fourth');
  assert.match(await words('care-drop'), /Убрали · Метформин/i);
  assert.equal(await words('goal-result'), 'Цель не достигнута');
  assert.match(await words('goal-previous'), /A.*75 %/);
  await frame('goal-result', 'missed');
  await tap('daily-to-list'); await show('daily-' + date);
  assert.match(await words('daily-' + date), /Сыгран: A/);
}
