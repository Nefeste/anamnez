// Проверка через готовую сборку. Для перехода к редкой паре загружаем только
// сохранение до расспроса. Текст, очки и проверку ответа полностью даёт игра.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export async function interviewChoice({ p, id, seen, show, words, tap, shot, log, promptInView }) {
  const key = 'anamnez:saves/briefing.json';
  const state = () => p.evaluate(k => JSON.parse(localStorage.getItem(k))?.data, key);
  const reload = async () => {
    await p.goto('http://localhost/');
    await show('menu-briefing');
    await tap('menu-briefing');
  };
  const load = async (n, legacy = false) => {
    const done = [0, 2, 1][n % 3];
    const saved = legacy ? JSON.parse(readFileSync(new URL('../test/fixtures/saves/briefing-v3.json', import.meta.url), 'utf8'))
      : { schemaVersion: 4, savedAt: '2026-12-28T09:00:00Z', data: {
        deck: 'contrast', number: n, results: Array(done).fill(true), corrected: [],
        talk: {}, film: {}, lab: { order: [], checked: false },
      } };
    await p.evaluate(({ key, saved }) => localStorage.setItem(key, JSON.stringify(saved)), { key, saved });
    await reload();
  };
  const box = async name => {
    const el = id(name);
    const rect = await el.boundingBox();
    assert(rect && rect.width >= 48 && rect.height >= 48, name + ' меньше 48');
    assert(await el.evaluate(e => e.scrollWidth <= e.clientWidth + 1), name + ' не помещается');
    assert(rect.x >= -1 && rect.x + rect.width <= p.viewportSize().width + 1, name + ' за краем');
  };
  const review = async (topic, choice) => {
    await show('interview-topic-' + topic);
    assert.equal(await seen('interview-check'), 0);
    await tap('interview-topic-' + topic);
    await show('interview-reply');
    assert.equal(await seen('interview-check'), 0);
    assert.equal(await seen('interview-result'), 0);
    await tap('interview-guess-' + choice);
    await show('interview-check');
    assert.equal(await seen('interview-check-result'), 0);
    for (const name of ['0', '1', 'tie']) {
      await box('interview-check-' + name);
      await promptInView(id('interview-check-' + name), 'check-' + name);
    }
    await promptInView(id('interview-next'), 'quick');
  };
  const pick = async (answer, pattern) => {
    const before = await state();
    await tap('interview-check-' + answer);
    await show('interview-check-result');
    const feedback = await words('interview-check-result');
    assert.match(feedback, pattern);
    const after = await state();
    assert.deepEqual(after, { ...before, talk: { ...before.talk, check: answer } });
    return feedback;
  };
  await tap('menu-briefing');
  await review(0, 0);
  await shot('opening');
  await tap('interview-next');
  await show('film-show');
  assert.deepEqual((await state()).results, [true]);
  // Зачёт первой попытки не меняется ни при втором вопросе, ни при дополнительной задаче.
  await load(3);
  await review(0, 0);
  assert.match(await words('interview-result'), /другая версия/);
  await shot('behind');
  log.samples.leader = await pick(0, /Верно.*уступает.*3.*7/);
  await shot('leader');
  await reload();
  assert.equal(await words('interview-check-result'), log.samples.leader);
  await tap('interview-other');
  await show('interview-reply');
  assert.equal(await seen('interview-check'), 0);
  assert.equal(await seen('interview-difference'), 0);
  await tap('interview-guess-1');
  assert.match(await words('interview-difference'), /\+2, теперь \+1/);
  assert.match(await words('interview-check'), /Где разрыв больше/);
  await shot('compare');
  log.samples.gap = await pick(1, /Верно.*разница 4.*5/);
  await shot('gap');
  await tap('interview-next'); await show('film-show');
  assert.deepEqual((await state()).results, [false]);
  assert.deepEqual((await state()).corrected, [0]);
  // При одинаковом разрыве ничья возможна, даже если на каждой ветви есть лидер.
  await load(6);
  await review(1, 0);
  await tap('interview-other'); await tap('interview-guess-1');
  log.samples.equalGap = await pick('tie', /Верно.*одинаковый.*8/);
  await reload();
  assert.equal(await words('interview-check-result'), log.samples.equalGap);
  await tap('interview-next'); await show('film-show');
  assert.deepEqual((await state()).results, [true]);
  // Отрицание — только про срок уже названных жалоб.
  await load(7);
  await tap('interview-topic-0');
  assert.match(await words('interview-reply'), /дольше десяти дней.*дольше десяти дней не было/);
  await tap('interview-guess-0');
  assert.match(await words('interview-result'), /Верно/);
  assert.match(await words('interview-check-0'), /1 → 2/);
  await pick(0, /Посмотрите.*уступает/);
  await tap('interview-next'); await show('briefing-result');
  assert.deepEqual((await state()).results, [true, true, true]);
  // Здесь обе версии получили по два очка.
  await load(12);
  await review(1, 1);
  await shot('tied');
  log.samples.tie = await pick('tie', /Верно.*по 2 из 10/);
  await shot('tie');
  // Возвращаемся на результат 1.1.17. В новой колоде по тому же индексу другой пациент.
  await load(10, true);
  await show('interview-check');
  assert.match(await words('interview-check-0'), /1 → 4/);
  assert.match(await words('interview-check-1'), /8 → 5/);
  log.samples.carried = await pick(1, /Верно.*уступает.*4.*5/);
  await shot('legacy');
  await tap('interview-next'); await show('briefing-result');
  assert.deepEqual((await state()).results, [true, false, true]);
  assert.equal((await state()).deck, 'mixed');
  await tap('briefing-again'); await show('lab-check');
  assert.equal((await state()).deck, 'contrast');
}

export async function reasonTrail({ id, seen, show, words, wait, tap, shot, date, order, promptInView, log }) {
  await tap('menu-daily'); await tap('daily-' + date);
  await tap('tab-order');
  await order('hba1c', 'гликированный');
  await order('glucose_lab', 'глюкоза крови натощак');
  await tap('order-send', 1080);
  await tap('tab-ask'); await tap('exam-exam.ask_general'); await tap('exam-exam.ask_urinary');
  await tap('visit-wait', 940); await tap('visit-wait', 940);
  await tap('visit-decide'); await tap('dx-cond.diabetes2_new');
  await tap('decision-to-plan'); await tap('setting-home');
  await tap('tx-tx.lifestyle'); await tap('tx-tx.metformin');
  assert.equal(await seen('summary-trail'), 0);
  assert.equal(await seen('visit-truth'), 0);
  await tap('visit-finish'); await show('day-recap'); await wait(500);
  const points = await words('summary-points');
  const support = await words('summary-support');
  const trail = await words('summary-trail');
  assert.match(points, /24 из 27.*A от 23.*доводы 0 из 3/);
  assert.match(support, /Доводы D · 20 %.*для C нужно 25 %/);
  assert.match(trail, /23 % → 2 % → 20 %/);
  await promptInView(id('day-options'), 'next-day-action');
  await shot('why');
  await id('summary-trail').scrollIntoViewIfNeeded();
  await shot('trail');
  await tap('visit-path');
  const steps = await words('visit-path-sheet');
  assert.match(steps, /Глюкоза крови натощак.*23 → 2 %.*Гликированный гемоглобин.*2 → 20 %/);
  log.samples.reason = { points, support, trail };
}
