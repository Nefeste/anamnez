// Организатор. Функция зачёта и область заливки процедурного рисунка.
import {join} from 'node:path';
const read = path => import(join(process.cwd(), 'src', path + '.ts'));
const {filmTask,checkFilm} = await read('state/film');
const {collapsedLung,XRAY_ASPECT}=await read('render/xray/chestGeometry');
const {hits}=await read('render/xray/marks');
import assert from 'node:assert/strict';

const f=filmTask(4), contour=f.mark.area, edge=collapsedLung(f.image);
assert.ok(edge);
const inside=(shape,x,y)=>hits(shape,[x,y],XRAY_ASPECT,0);
const inner={outlines:[edge],anchor:edge[0]};
function inspect(x,y){
 const inOuter=inside(contour,x,y),inInner=inside(inner,x,y);
 return {x,y,inOuter,inInner,inPaintedRing:inOuter&&!inInner,accepted:checkFilm(f.mark,{x,y},XRAY_ASPECT)??null};
}
const samples=[inspect(.32,.22),inspect(.418,.522),inspect(.71,.53),inspect(-.02,.53)];
let n=0,out=0,soft=0,insideRing=0;
for(let i=0;i<250;i++)for(let j=0;j<250;j++){
 const r=inspect((i+.5)/250,(j+.5)/250);
 if(r.accepted)n++;
 if(r.inOuter)out++;
 if(r.inOuter&&r.inInner)soft++;
 if(r.inPaintedRing)insideRing++;
}
const doc={id:5,aspect:XRAY_ASPECT,label:f.mark.label,grid:250,samples,accepted:n,strict:out,innerInsideOutline:soft,ring:insideRing};
console.log(JSON.stringify(doc,null,2));
