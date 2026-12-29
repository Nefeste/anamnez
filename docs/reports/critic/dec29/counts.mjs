// Изолированный анализ организатора. Запуск из worktree приложения без импорта UI критика.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const location=process.cwd();
const file=path=>join(location,path);
const source=name=>import(file('src/state/'+name+'.ts'));
const app=JSON.parse(readFileSync(file('app.json'),'utf8')).expo;
const {db}=await import(file('src/content/index.ts'));
assert.deepEqual([app.slug,db.hash,db.contentVersion],['anamnez','7fdd9f95',88]);
const {interview,interviewCount,interviewCheck}=await source('interview');
const {sequence}=await source('briefing');
const {filmCount,filmTask,filmAsset}=await source('film');
const {lotCount,labTask,plans,schedule}=await source('lab');
const hash=x=>createHash('sha256').update(x).digest('hex');
const cases=[];
for(let n=0;n<interviewCount;n++){
 const intro=interview(n),initial=intro.pair.map(h=>h.outOf10);
 assert.equal(intro.review,undefined);assert.equal(intro.reply,undefined);
 const branches=[0,1].map(i=>{
   const shown=interview(n,i);
   assert.equal(shown.review,undefined);
   const {review}=interview(n,i,0);
   assert.equal(typeof review.correct,'boolean');
   const after=review.values.map(p=>p.after);
   const lead=after[0]===after[1]?'tie':+(after[1]>after[0]);
   if(interviewCheck)assert.equal(interviewCheck(review,undefined,0).answer.winner,lead);
   const gain=after.map((v,j)=>v-initial[j]);
   assert.equal(gain.filter(x=>x>0).length,1);
   assert.equal(gain.findIndex(x=>x>0),review.winner);
   return {question:shown.reply.question,reply:shown.reply.answer,score:after,
     delta:gain,growing:review.winner,leader:lead,margin:Math.abs(after[0]-after[1])};
 });
 const newCheck=branches[0].margin===branches[1].margin?'tie':+(branches[1].margin>branches[0].margin);
 const pair=intro.pair.map(h=>h.name);
 const publicInput=hash(JSON.stringify([pair,initial,intro.complaints,branches]));
 cases.push({round:n+1,order:sequence(n),pair,initial,branches,newCheck,publicInput});
}
const films=[];
for(let n=0;n<filmCount;n++){
 const image=filmTask(n),asset=filmAsset(image.image);
 assert.equal(asset,filmAsset(filmTask(n+filmCount).image));
 films.push({round:n+1,name:image.title,task:image.mark.label,sha256:hash(readFileSync(file('public/'+asset)))});
}
const lots=[];
for(let n=0;n<lotCount;n++){
 const {samples,target,best}=labTask(n);
 const choices=plans.map(order=>({order,finish:schedule(samples,order).end}));
 const pass=choices.filter(v=>v.finish<=target);
 assert.equal(pass.length,1);assert.deepEqual(pass[0].order,best);
 const byTime=(a,b)=>samples[b].lab-samples[a].lab||a-b;
 const long=[0,1,2].sort(byTime);
 const fast=[];let at=0;
 while(fast.length<3){
  const left=long.filter(i=>!fast.includes(i));
  const next=left.find(i=>samples[i].ready<=at)??left.toSorted((a,b)=>samples[a].ready-samples[b].ready)[0];
  fast.push(next);at=Math.max(at,samples[next].ready)+samples[next].work;
 }
 lots.push({round:n+1,samples,target,solution:best,choices,
   startsLongest:samples[best[0]].lab===samples[long[0]].lab,
   longFirst:long,longResult:schedule(samples,long).end,available:fast,availableResult:schedule(samples,fast).end});
}
console.log(JSON.stringify({version:app.version,code:app.android.versionCode,content:db.hash,cases,films,lots}));
