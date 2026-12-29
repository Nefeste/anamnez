// Независимые позиции до действия. Все отметки, ответы и проверки — касаниями в игре.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

export async function courseRun({ p, id, seen, show, words, wait, tap, shot, log, promptInView, large }) {
  const slot = 'anamnez:saves/briefing.json';
  const saved = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)).data, slot);
  const open = async (n, done = 0, legacy = false) => {
    const value = legacy ? JSON.parse(readFileSync(new URL('../test/fixtures/saves/briefing-v4.json', import.meta.url)))
      : { schemaVersion: 5, savedAt: '2026-12-29T12:00:00Z',
        data: { number:n, deck:'contrast', programme:'course', results:Array(done).fill(true),
          talk:{}, film:{}, lab:{order:[],checked:false}, corrected:[] } };
    await p.evaluate(([k,v]) => localStorage.setItem(k,JSON.stringify(v)), [slot,value]);
    await p.goto('http://localhost/'); await tap('menu-briefing');
  };
  const pick = async (...indices) => {
    for (const i of indices) {
      const b = await id('lab-'+i).boundingBox();
      assert(b && b.width>=48 && b.height>=48 && b.x+b.width<=p.viewportSize().width+1);
      await tap('lab-'+i);
    }
  };
  const check = async () => { await tap('lab-check'); await show('lab-result'); return words('lab-result'); };
  await open(3,2);
  await show('lab-priority');
  await shot('deadline');
  await pick(1,0,2);
  assert.match(await words('lab-total'), /22 мин/);
  assert.match(await words('lab-priority-late'), /11 мин/);
  await shot('miss-before');
  assert.match(await check(), /опоздание на 11.*22.*26/i);
  await shot('miss-after');
  await tap('lab-solution');
  assert.match(await words('lab-result'), /26 мин/);
  await tap('lab-retry');
  await pick(2,1,0);
  assert.match(await check(), /26 мин/);
  await tap('lab-next');await show('briefing-result');
  assert.deepEqual((await saved()).results,[true,true,false]);
  assert.deepEqual((await saved()).corrected,[2]);
  await promptInView(id('briefing-again'),'preview');
  await shot('next');
  await open(4,1);
  await pick(0,1,2);
  assert.match(await words('lab-total'), /21 мин/);
  await tap('lab-undo');await tap('lab-undo');await tap('lab-undo');
  await pick(1,2,0);
  assert.match(await check(), /20 мин/);
  await shot('detour');
  await open(5);
  await show('lab-clock');
  assert.match(await words('lab-mode'), /Один прибор/);
  await shot('single');
  await pick(0,2,1);
  assert.match(await check(), /18 мин/);
  assert.equal(await seen('lab-wait-1'),1);
  await shot('single-done');
  await open(8);
  await show('lab-3');
  await shot('four');
  await promptInView(id('lab-3'), 'last-sample');
  await pick(1,2);
  await p.reload();await show('lab-3');
  assert.deepEqual((await saved()).lab.order,[1,2]);
  assert(await id('lab-check').isDisabled());
  await pick(0,3);
  assert.match(await check(), /22 мин/);
  await shot('four-done');
  // Две доставки на один прибор. Срочная проба должна дождаться доставки,
  // при этом важно начать подготовку ещё одной до освобождения прибора.
  await open(20);
  await show('lab-3');
  assert.match(await words('lab-mode'), /Один прибор/);
  assert.match(await words('lab-priority'), /Вера.+20/);
  await shot('combined');
  await pick(3,2,0,1);
  assert.match(await words('lab-total'), /37 мин/);
  assert.equal(await seen('lab-priority-late'),0);
  assert.match(await check(), /37 мин.*Вера.*17.*20/);
  assert.equal(await seen('lab-wait-1'),1);
  await shot('combined-done');
  await open(8,0,true);
  await show('lab-order');
  assert.deepEqual((await saved()).lab.order,[0,2]);
  assert.equal(await seen('lab-3'),0);
  await pick(1);await check();await tap('lab-next');
  assert.equal((await saved()).programme,'classic');
  await open(2,1);
  await tap('interview-topic-0');await tap('interview-guess-1');await tap('interview-other');
  await show('interview-forecast');
  assert.equal(await seen('interview-result'),0);
  await tap('forecast-1');await shot('forecast');
  await p.reload();await show('interview-forecast');
  assert.equal((await saved()).talk.forecast,1);
  await tap('interview-guess-1');await show('interview-check-result');
  assert.match(await words('interview-check-result'), /Верно/);
  await shot('forecast-done');
  const observed = [];
  for (const [index,[x,y,result]] of [[.32,.22,'hit'],[.418,.522,'miss'],[.71,.53,'miss'],[-.02,.53,null]].entries()) {
    await open(4);
    await show('film-ready');await wait(500);
    const box = await id('film-field').boundingBox();
    const w = Math.min(box.width,box.height/1.1);
    const px = Math.round(box.x + box.width/2 + (x-.5)*w);
    const py = Math.round(box.y + box.height/2 + (y-.5)*w*1.1);
    if (!large) assert.deepEqual([px,py],[[126,250],[155,351],[244,353],[23,353]][index]);
    await p.touchscreen.tap(px,py);await wait(900);
    if(result===null) {
      assert(await id('film-check').isDisabled());
      assert.equal((await saved()).film.pin,undefined);
      await shot('margin');
    } else {
      await tap('film-check');await show('film-next');await wait(430);
      const data = (await saved()).film;
      assert.equal(data.answer,result);
      assert.equal(data.first,result==='hit');
      const badge=p.locator('[data-testid^="viewer-mark-"]:visible').first();
      await promptInView(badge,'badge-'+index);
      const bounds = await badge.boundingBox();
      const field = await id('film-field').boundingBox();
      assert(bounds.y>=field.y && bounds.x>=field.x && bounds.x+bounds.width<=field.x+field.width+1);
      await shot('air-'+index);
    }
    observed.push({px,py,result});
  }
  log.samples.taps=observed;
  await open(3,1);
  await show('film-ready');
  await shot('levels');
  await tap('film-show');await show('film-next');
  await shot('levels-solution');
}
