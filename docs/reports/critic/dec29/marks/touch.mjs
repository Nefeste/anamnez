// Follow the game's menus inside fresh, isolated contexts. The saved position precedes the image task.
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import {readFileSync,writeFileSync,mkdirSync,statSync,readdirSync}from 'node:fs';
import {join,sep,resolve}from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const {chromium}=createRequire(resolve('package.json'))('playwright');
const here=fileURLToPath(new URL('.',import.meta.url));
const root=resolve('dist-web'),origin='http://localhost/';
const points=JSON.parse(readFileSync(join(here,'targets.json'),'utf8'))
const output=resolve(process.argv[2]||'tools/e2e/out/dec29-marks');
mkdirSync(output,{recursive:true})
const js=join(root,'_expo/static/js/web'),sha=createHash('sha256').update(readFileSync(join(js,readdirSync(js).find(f=>f.endsWith('.js'))))).digest('hex')
assert.equal(sha,JSON.parse(readFileSync(join(here,'observed.json'))).js)
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,headless:true,args:['--use-gl=angle','--use-angle=gl-egl','--ignore-gpu-blocklist']})
const log={js:sha,viewport:{width:360,height:740},errors:[],trials:[]}
try {
 const p=await browser.newPage({viewport:log.viewport,isMobile:true,hasTouch:true,locale:'ru-RU',deviceScaleFactor:1,colorScheme:'light'})
 p.on('pageerror',e=>log.errors.push(e.message));
 p.setDefaultTimeout(60000)
 await p.route('**/*',async r=>{
  const u=new URL(r.request().url())
  if(u.origin!==new URL(origin).origin)return r.abort()
  const f=resolve(root,'.'+decodeURIComponent(u.pathname))
  if(f!==root&&!f.startsWith(root+sep))return r.abort()
  return r.fulfill({path:statSync(f,{throwIfNoEntry:false})?.isFile()?f:join(root,'index.html')})
 })
 const id=v=>p.locator('[data-testid="'+v+'"]:visible').last()
 const tap=async v=>{await id(v).tap();await p.waitForTimeout(700)}
 const file='anamnez:saves/briefing.json'
 const saved=()=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)).data.film,file)
 await p.goto(origin);await tap('accept-disclaimer');await tap('doctor-portrait-2');await tap('doctor-submit');await id('menu-briefing').waitFor()
 for(const [n,t]of points.samples.entries()){
  await p.evaluate(k=>localStorage.setItem(k,JSON.stringify({schemaVersion:4,savedAt:'2026-12-29T06:00:00Z',data:{number:4,deck:'contrast',results:[],corrected:[],talk:{},film:{},lab:{order:[],checked:false}}})),file)
  await p.goto(origin)
  await tap('menu-briefing')
  await id('film-ready').waitFor()
  await p.waitForTimeout(600)
  const box=await id('film-field').boundingBox()
  const w=Math.min(box.width,box.height/points.aspect),h=w*points.aspect
  const x=Math.round(box.x+box.width/2+(t.x-.5)*w),y=Math.round(box.y+box.height/2+(t.y-.5)*h)
  assert(x>=box.x&&x<box.x+box.width&&y>=box.y&&y<box.y+box.height)
  await p.touchscreen.tap(x,y);await p.waitForTimeout(900)
  await p.screenshot({path:join(output,'tap-'+(n+1)+'.png')})
  if(t.accepted===null){
    assert(await id('film-check').isDisabled())
    const hint=await id('film-hint').innerText()
    assert.match(hint,/самого снимка/)
    assert.equal((await saved()).pin,undefined)
    log.trials.push({n:n+1,x,y,hint,checkDisabled:true});continue
  }
  const a=await saved()
  assert.ok(Math.abs(t.x-a.pin.x)<.01&&Math.abs(t.y-a.pin.y)<.01)
  await tap('film-check');await id('film-next').waitFor()
  const b=await saved()
  assert.equal(b.first,t.accepted);assert.equal(b.answer,t.accepted?'hit':'miss')
  const caption=await id('film-hint').innerText()
  log.trials.push({n:n+1,x,y,caption,film:b})
  await p.screenshot({path:join(output,'check-'+(n+1)+'.png')})
 }
 assert.deepEqual(log.errors,[])
 console.log(log.trials.map(t=>[t.n,t.x,t.y,t.film?.answer,t.checkDisabled]))
} finally {
 writeFileSync(join(output,'observed.json'),JSON.stringify(log,null,2)+'\n');await browser.close()
}
