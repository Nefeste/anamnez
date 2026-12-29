import assert from 'node:assert/strict';

// Регрессии 11.2. Открываем позиции до выбора, дальше только действия в игре.
export async function branching({ p, id, show, seen, tap, wait, shot, log, words, promptInView, large }) {
  const slot='anamnez:saves/briefing.json';
  const saved=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)).data,slot);
  const open=async(number,done=0)=>{
    const value={schemaVersion:5,savedAt:'e2e',data:{number,programme:'course',deck:'contrast',talk:{},
      lab:{order:[],checked:false},film:{},results:Array(done).fill(true),corrected:[]}};
    await p.evaluate(([key,v])=>localStorage.setItem(key,JSON.stringify(v)),[slot,value]);
    await p.goto('http://localhost/');
    await tap('menu-briefing');
  };
  const menu=async button=>{
    await tap(button);
    await p.waitForURL('http://localhost/',{timeout:7000});
    await show('menu-briefing');
  };
  const reload=async()=>{
    await p.reload();
    await p.locator('#splash').waitFor({state:'detached'});
    await wait(120);
    await id('briefing-home').waitFor({timeout:6000});
    const box=await id('briefing-home').boundingBox();
    assert(box.width>=48 && box.height>=48,JSON.stringify(box));
    await promptInView(id('briefing-home'),'back');
  };

  await open(3,2);
  await tap('lab-2');await tap('lab-1');
  const before=await saved();
  assert.deepEqual(before.lab.order,[2,1]);
  await shot('before');
  await reload();
  await shot('restored');
  assert.deepEqual(await saved(),before);
  await menu('briefing-home');
  await shot('home');
  await tap('menu-briefing');await show('lab-0');
  assert.deepEqual(await saved(),before);
  await reload();
  await tap('lab-0');await tap('lab-check');await tap('lab-next');
  await show('briefing-result');
  const result=await saved();
  assert.deepEqual(result.results,[true,true,true]);
  await menu('briefing-back');
  await tap('menu-briefing');await show('briefing-result');
  assert.deepEqual(await saved(),result);
  await menu('briefing-back');
  await tap('menu-briefing');await show('briefing-result');
  await reload();await shot('summary');
  await menu('briefing-back');await shot('exit');
  await tap('menu-briefing');
  assert.deepEqual(await saved(),result);
  log.samples.order=before.lab.order;
  log.samples.results=result.results;

  // Раньше исправление начала очереди требовало шести действий.
  await open(2);
  await tap('lab-0');await tap('lab-1');await tap('lab-2');
  assert.match(await words('lab-total'), /25 мин/);
  await shot('order-before');
  await tap('lab-1');
  assert.deepEqual((await saved()).lab.order,[1,0,2]);
  assert.match(await words('lab-total'), /22 мин/);
  await shot('order-after');
  await reload();
  assert.deepEqual((await saved()).lab.order,[1,0,2]);
  await tap('lab-undo');
  assert.deepEqual((await saved()).lab.order,[0,1,2]);
  assert.match(await words('lab-total'), /25 мин/);
  await tap('lab-undo');
  assert.deepEqual((await saved()).lab.order,[0,1]);
  await tap('lab-undo');await tap('lab-undo');
  await tap('lab-1');await tap('lab-0');
  await tap('lab-2');await tap('lab-check');
  assert.equal((await saved()).lab.first,true);
  await open(8,3);
  assert.match(await words('briefing-again'),/четырёх проб.*срочная/);
  await shot('tenth');

  const imageChecks=[];
  for(const [i,[x,y,result]] of [[127,261,'miss'],[107,368,'hit'],[258,379,'hit'],[180,368,'miss']].entries()){
    await open(1);await show('film-ready');await wait(300);
    const field=await id('film-field').boundingBox();
    const scale=Math.min(field.width,field.height/1.1)/(333/1.1);
    const px=Math.round(field.x+field.width/2+(x-180)*scale);
    const py=Math.round(field.y+field.height/2+(y-177-333/2)*scale);
    if(!large)assert.deepEqual([px,py],[x,y]);
    await p.touchscreen.tap(px,py);await wait(780);await tap('film-check');await show('film-next');
    assert.equal((await saved()).film.answer,result);
    const hint=await words('film-hint');
    if(i===0)assert.match(hint,/Выше цели/);
    if(i===3)assert.match(hint,/между пятнами/);
    await shot('patch-'+i);
    imageChecks.push({px,py,result,hint});
  }
  log.samples.patches=imageChecks;

  for(const [n,first] of [[3,0],[5,1]]){
    await open(n,n===5?1:0);
    await tap('interview-topic-'+first);await tap('interview-guess-1');await tap('interview-other');
    await show('interview-forecast');
    assert.equal(await seen('interview-share'),0);
    assert.equal(await seen('interview-result'),0);
    if(n===5){
      assert.equal(await seen('forecast-0'),0);
      await promptInView(id('forecast-tie'),'same');
      await promptInView(id('forecast-1'),'larger');
      await shot('zero');
      await tap('forecast-1');
    }
    await tap('interview-guess-1');
    await show('interview-share');
    const s=await words('interview-share');
    assert.match(s,n===3?/27 %.*3 из 10.*22 %.*2 из 10/:/48 %.*5 из 10.*27 %.*3 из 10/);
    log.samples['share-'+n]=s;
    await id('interview-share').scrollIntoViewIfNeeded();
    await shot('share-'+n);
  }
}
