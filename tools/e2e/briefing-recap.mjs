import assert from 'node:assert/strict';

// Позиции до решения задачи. Исходы всех проверяемых действий даёт игра.
export async function recapTest({ p,id,seen,show,tap,shot,wait,words,log,large,promptInView }) {
  const slot='anamnez:saves/briefing.json';
  const state=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)).data,slot);
  const open=async(number,results=[],extra={})=>{
    const data={number,results,programme:'course',deck:'contrast',corrected:[],talk:{},film:{},lab:{order:[],checked:false},...extra};
    await p.evaluate(([k,data])=>localStorage.setItem(k, JSON.stringify({schemaVersion:5,savedAt:'e2e',data})),[slot,data]);
    await p.goto('http://localhost/');
    await tap('menu-briefing');
  };
  const restore=async name=>{
    await p.reload();
    await show(name);
    await p.locator('#splash').waitFor({state:'detached'});
  };
  const choose=async(...indices)=>{ for(const i of indices)await tap('lab-'+i); };
  const plan=async(order,time)=>{
    assert.deepEqual((await state()).lab.order,order);
    if(time!==undefined)assert.equal(await words('lab-total'),time+' мин');
  };
  const place=async(x,y,aspect)=>{
    const b=await id('film-field').boundingBox();
    const width=Math.min(b.width,b.height/aspect);
    const px=Math.round(b.x+b.width/2+(x-.5)*width), py=Math.round(b.y+b.height/2+(y-.5)*width*aspect);
    await p.touchscreen.tap(px,py);
    await wait(680);
    await tap('film-check');await show('film-next');
    return [px,py];
  };
  await open(1,[true]);
  await choose(2,0,1);await plan([2,0,1],15);await shot('initial');
  await choose(1);await plan([2,1,0],18);await shot('changed');
  await restore('lab-order');
  await tap('lab-undo');await plan([2,0,1],15);await shot('undo');
  await tap('lab-undo');await plan([2,0]);
  assert(await id('lab-check').isDisabled());
  await choose(1);await tap('lab-check');
  assert.equal((await state()).lab.first,true);
  await open(8);
  await choose(1,2,0,3);await choose(3,2);
  await plan([2,1,3,0]);
  await tap('lab-undo');await plan([1,2,3,0]);
  await restore('lab-order');
  await tap('lab-undo');await plan([1,2,0,3]);
  await tap('lab-check');assert.equal((await state()).lab.first,true);
  log.samples.undo=[15,18,15];

  // Верно в зачёте и промах в прогнозе лидера.
  await open(5,[true],{recent:[3,2,2,3,3]});
  await tap('interview-topic-1');await tap('forecast-1');await tap('interview-guess-1');
  const growth=await words('interview-result');
  const leader=await words('interview-forecast-result');
  assert.match(growth,/в зачёт.*Верно.*вторую.*\+3/i);
  assert.match(leader,/«Вторая».*«Поровну»/);
  assert.doesNotMatch(await words('interview-check-1'),/Ваш ответ в тренировке/);
  await promptInView(id('interview-forecast-result'),'outcome');
  await shot('tie');
  await restore('interview-forecast-result');
  assert.equal(await words('interview-forecast-result'),leader);
  await tap('interview-other');await tap('interview-guess-1');
  await tap('interview-next');await show('film-ready');
  assert.deepEqual((await state()).opening,{topic:1,guess:1});
  await tap('film-check');await tap('film-retry');await show('film-ready');
  await place(.24,.15,1.2);await tap('film-next');await show('briefing-result');
  assert.deepEqual((await state()).results,[true,true,false]);
  assert.deepEqual((await state()).corrected,[2]);
  assert.match(await words('recap-interview'),/сначала стало лучше.*\+3.*риносинусит/i);
  assert.match(await words('recap-film'),/свободный газ/i);
  assert.match(await words('briefing-recent'),/6 партий.*15 из 18/);
  await promptInView(id('summary-film'),'correction');
  await shot('corrected');
  await tap('briefing-again');await show('interview-topic-0');
  assert.deepEqual((await state()).recent,[3,2,2,3,3,2]);

  // Прогноз сделан словами «Меньше», «Таким же» — фактическое изменение разрыва.
  await tap('interview-topic-0');await tap('interview-guess-1');
  await tap('interview-other');await tap('forecast-0');await tap('interview-guess-0');
  const gap=await words('interview-forecast-result');
  assert.match(gap,/«Меньше».*«Таким же»/);
  assert.match(await words('interview-result'),/тренировка.*Верно/i);
  await shot('gap');
  log.samples.verdict={growth,leader,gap};

  // Граница только в пределах поля лёгкого. Первое касание — точка игрока в 11.3.
  log.samples.fluid=[];
  for(const [i,[x,y,accept]] of [[274,385,true],[240,422,false],[181,429,false],[266,350,false]].entries()){
    await open(9,[true]);await show('film-ready');await wait(440);
    const [px,py]=await place(.5+(x-180)/(333/1.1),(y-177)/333,1.1);
    if(!large)assert.deepEqual([px,py],[x,y]);
    const {answer}= (await state()).film;
    assert.equal(answer,accept?'hit':'miss');
    await shot('fluid-'+i);
    log.samples.fluid.push({px,py,answer});
  }
  await open(9,[true,true],{recent:Array(9).fill(3),opening:{topic:0,guess:1}});
  await choose(2,1,3,0);await tap('lab-check');await tap('lab-next');await show('briefing-result');
  const receipt=await words('briefing-result');
  assert.match(receipt,/10 партий.*30 из 30/);
  assert.match(await words('recap-interview'),/кашель.*бронхит/i);
  assert.match(await words('recap-film'),/Жидкость/);
  assert.match(await words('summary-lab'),/32 мин/);
  await shot('ten');
  await restore('briefing-result');
  assert.equal(await words('briefing-result'),receipt);
  await tap('briefing-again');
  assert.deepEqual((await state()).recent,Array(9).fill(3));
  assert.equal((await state()).opening,undefined);
  log.samples.receipt=receipt;
}
