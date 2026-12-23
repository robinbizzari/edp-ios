const fs=require('node:fs'),assert=require('node:assert/strict');
const s=fs.readFileSync('EDP-iOS/Tri/web/app.js','utf8');
const pop=s.slice(s.indexOf('function pop32'),s.indexOf('function rebuild()'));
const source=s.slice(s.indexOf('async function nearbyImages'),s.indexOf('let groupingVersion'));
const {nearbyImages,pop32}=new Function('sleep',pop+source+';return {nearbyImages,pop32}')(ms=>new Promise(r=>setTimeout(r,ms)));
let seed=71;
const rand=()=>seed=(Math.imul(seed,1664525)+1013904223)|0;
function make(n){
 const a=[];
 for(let i=0;i<n;i++){
  const p={h1:rand(),h2:rand(),date:1700000000000-i*1200,dateExif:i%4!==0};
  if(i%11===5){p.h1=a[i-1].h1^3;p.h2=a[i-1].h2^31}
  if(i%13===9){p.h1=a[i-4].h1;p.h2=a[i-4].h2}
  a.push(p);
 }
 return a;
}
function graph(n){
 const roots=Array.from({length:n},(_,i)=>i);
 const root=i=>{while(i!==roots[i])i=roots[i]=roots[roots[i]];return i};
 return {join(i,j){const a=root(i),b=root(j);roots[Math.max(a,b)]=Math.min(a,b)},list:()=>roots.map(root)};
}
(async()=>{
 for(const t of [0,4,8,10,12,20]){
  const a=make(1050),g=graph(a.length),expected=graph(a.length);
  for(let i=0;i<a.length;i++)for(let j=0;j<i;j++){
   const x=a[i],y=a[j],d=pop32(x.h1^y.h1)+pop32(x.h2^y.h2);
   if(d<=t||(d<=t+8&&x.dateExif&&y.dateExif&&y.date-x.date<=6000))expected.join(i,j);
  }
  await nearbyImages(a,t,6000,g.join,()=>true);assert.deepEqual(g.list(),expected.list());
  console.log('Reference OK',t);
 }
 for(const n of [9001,20001]){
  const a=make(n),g=graph(n);let checks=0;
  console.time(String(n));await nearbyImages(a,10,6000,g.join,()=>{checks++;return true});console.timeEnd(String(n));
  const result=g.list();assert.equal(result[4],result[5]);assert.ok(checks>1);
 }
 const a=make(9001);assert.equal(await nearbyImages(a,10,6000,()=>{},()=>false),false);
 console.log('Interruption OK')
})().catch(err=>{console.error(err);process.exitCode=1});
