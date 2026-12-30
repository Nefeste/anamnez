// Проверяем готовую игру, в том числе реальный звук вкладки и движение шкалы.
// Без музыки, чтобы различить два исхода. Второй проход в тишине и без движения.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { listen, record, status } from './capture-audio.mjs';

export async function signals({ p, id, seen, show, words, wait, tap, shot, out, log, promptInView, large }) {
  await listen(p);
  const key = 'anamnez:saves/briefing.json';
  const saved = () => p.evaluate(k => JSON.parse(localStorage.getItem(k)).data, key);
  const start = async (number, done = 0) => {
    await p.evaluate(({ k, number, done, large }) => {
      const b = { number, deck:'contrast', programme:'course', results:Array(done).fill(true), corrected:[],
        talk:{}, film:{}, lab:{order:[],checked:false} };
      localStorage.setItem(k, JSON.stringify({schemaVersion:5,savedAt:'e2e',data:b}));
      const settings = 'anamnez:saves/settings.json';
      const s = JSON.parse(localStorage.getItem(settings));
      Object.assign(s.data, {sound:large?0:1, music:0, ambience:false, lessMotion:large});
      localStorage.setItem(settings, JSON.stringify(s));
    }, {k:key, number, done, large});
    await p.goto('http://localhost/');
    await tap('menu-briefing');
  };
  const cue = async (name, button, tone) => {
    await wait(540);
    const before = await status(p);
    await tap(button, 1240);
    const after = await status(p);
    const list=after.log.slice(before.log.length).filter(x=>x.event==='playing' && /ready|stamp/.test(x.file));
    const signal=await record(p,join(out,name+'.wav'),before.frames,after.frames);
    assert(signal.end>signal.start);
    log.samples[name]={signal,list};
    if(large){
      assert.equal(list.length,0);
      assert.equal(signal.peak,0);
    }else{
      assert.equal(list.length,1,JSON.stringify(after.log.slice(-8)));
      assert(list[0].file.includes(tone),list[0].file);
      assert(signal.peak>0.02);
    }
  };
  // В одной паре растёт отстающая версия, в другой меняется и лидер.
  await start(3);
  await tap('interview-topic-0'); await show('interview-forecast');
  assert.equal(await seen('interview-result'),0);
  await tap('forecast-1'); await tap('forecast-1');
  assert.equal((await saved()).talk.forecast,undefined);
  await tap('forecast-0');
  await promptInView(id('forecast-0'),'choice');
  await promptInView(id('interview-guess-1'),'growth');
  await shot('forecast-first');
  await p.reload();await show('interview-forecast');
  assert.equal((await saved()).talk.forecast,0);
  await cue('answer','interview-guess-1','ready');
  assert.match(await words('interview-check-result'), /Верно.*уступает.*3.*7/);
  assert.equal((await saved()).talk.check,0);
  await shot('leader');
  await start(1,2);
  await tap('interview-topic-0');await tap('forecast-0');await tap('interview-guess-0');
  assert.match(await words('interview-check-result'), /Верно/);
  await tap('interview-next');
  assert.deepEqual((await saved()).results,[true,true,true]);

  // Полукруг сверху и дуга из группы, которую отмечает разбор.
  await start(3,1);await show('film-ready');await wait(300);
  const spot = async (x,y) => {
    const b=await id('film-field').boundingBox();
    const w=Math.min(b.width,b.height/1.2);
    await p.touchscreen.tap(b.x+b.width/2+(x-.5)*w,b.y+b.height/2+(y-.5)*w*1.2);
    await wait(710);
  };
  const top=async()=> (await id('film-field').boundingBox()).y;
  const y=[await top()];
  await shot('loop-before');
  await spot(.68,.195);y.push(await top());
  await shot('loop-point');
  await cue('miss','film-check','stamp');
  assert.equal((await saved()).film.answer,'miss');
  assert.match(await words('film-hint'),/Сверху нет штрихов/);
  y.push(await top());
  log.samples.fieldTop=y;
  await shot('loop-miss');
  assert(Math.max(...y)-Math.min(...y)<=1,'Снимок сдвинулся '+y.join(' → '));
  await tap('film-retry');
  await spot(.30,.58);
  await cue('hit','film-check','ready');
  await shot('loop-hit');
  assert.equal((await saved()).film.answer,'hit');
  assert.equal((await saved()).film.first,false);

  await start(3,2);await tap('lab-plan');
  assert.match(await words('lab-plan-on'),/Расчёт включён.*пробу.*с расчётом/);
  await promptInView(id('lab-plan-on'),'explain');
  await promptInView(id('lab-2'),'last-with-help');
  await shot('explained');
  await tap('lab-2');
  assert.match(await words('lab-plan-saved'),/С расчётом/);
  assert.match(await words('lab-total'),/8 мин/);
  await tap('lab-1');await tap('lab-0');
  const capture = await p.evaluateHandle(() => {
    const samples=[];
    let start;
    const read=t=>{
      const v=document.querySelector('[data-testid="lab-sweep-2"]');
      if(v){
        const st=getComputedStyle(v);
        start??=t;
        samples.push({ ms:Math.round(t-start),x:parseFloat(st.left),opacity:Number(st.opacity) });
      }
      if(!start || t-start<1600)requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
    return samples;
  });
  await tap('lab-check',50);
  await show('lab-sweep-2');
  await shot('time-a');await wait(190);await shot('time-b');
  await wait(1020);await shot('time-c');
  const checkpoints=log.samples.timeline=await capture.jsonValue();
  assert(checkpoints.length>0);
  assert.equal(checkpoints.at(-1).opacity,0);
  const active=checkpoints.filter(q=>q.opacity>0);
  if(large)assert.equal(active.length,0);
  else assert(new Set(active.map(q=>q.x)).size>=2,'не виден ход времени');
  await start(5);
  await tap('lab-0');await tap('lab-plan');
  assert.match(await words('lab-plan-saved'),/С расчётом/);
  assert.match(await words('lab-total'),/6 мин/);
  await shot('after-first');
  await start(20);await tap('lab-plan');
  await promptInView(id('lab-plan-on'),'four-help');
  await promptInView(id('lab-3'),'four-last-with-help');
  await shot('four-help');
  await start(6,3);
  assert.match(await words('briefing-again'),/прибор.*доставки/);
  await shot('eighth');
}
