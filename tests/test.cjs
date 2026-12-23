const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb');
const file=name=>fs.readFileSync('EDP-iOS/Tri/web/'+name,'utf8');
const dom=new JSDOM(file('index.html'),{url:'https://tri.test/',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,d=w.document,$=sel=>d.querySelector(sel);
const wait=async cond=>{for(let i=0;i<200;i++){if(cond())return;await new Promise(r=>setTimeout(r,10))}throw Error('délai '+d.querySelector('#sheet').textContent.slice(0,120))};
let calls=0,pairs=[],errors=[];
w.addEventListener('error',e=>errors.push(e.message));
Object.assign(w,{indexedDB,scrollTo(){},matchMedia:()=>({matches:false}),ResizeObserver:class{observe(){}},IntersectionObserver:class{observe(){}},TriNative:{isNative:true,platform:'ios',call:async(t,p)=>{
 if(t==='space.pending')return {version:2,count:pairs.length,pairs};
 if(t==='space.lot'){
  calls++;const id=p.ids[0];
  if(calls===2)return {error:'conversion'};
  if(calls===3)return {before:100,after:96,noGain:[id]};
  const pair={job:p.job,old:id,new:'copy'+id,verified:true,before:100,after:50};pairs.push(pair);return {...pair,created:1};
 }
 if(t==='space.finish')return {error:'cancelled'};
 return {assets:[],granted:false,items:[]};
}}});
w.HTMLCanvasElement.prototype.getContext=()=>({});w.eval(file('app.js').replace(/\r/g,'').replace('init();\n})();','window.readyTri=init();window.api={spaceSheet,show,addRecord,rebuild,renderAll,closeSheet,P,S,renderAlbumBar,renderTrash,renderVault};\n})();'));
(async()=>{
 await w.readyTri; const a=w.api;a.closeSheet();a.S.onboarded=true;
 for(let i=0;i<121;i++)a.addRecord({id:'ph:'+i,kind:'image',date:1700000000000,name:i+'.jpg',size:200000,albums:[],q:80, fav:i===0});
 a.rebuild();a.renderAll();a.spaceSheet('jpg');
 assert.equal(d.querySelectorAll('[data-pk]').length,120);
 $('[data-offset="120"]').click();assert.equal(d.querySelectorAll('[data-pk]').length,1);
 $('[data-pk]').click();$('[data-offset="0"]').click();$('[data-sprun]').click();
 await wait(()=>$('#spExport')&&$('#spHistory')&&$('[data-finish]'));
 assert.equal(calls,120);assert.equal(pairs.length,118);
 await wait(()=>$('[data-retry]'));assert.match($('#sheet').textContent,/118 vérifiés/);
 $('[data-retry]').click();assert.equal(d.querySelectorAll('[data-pk]').length,1);
 a.show('home');await wait(()=>$('[data-finish]'));
 $('#spHistory').click();$('[data-report]').click();assert.match($('#sheet').textContent,/1 échecs/);
 a.closeSheet();$('[data-finish]').click();$('#cfOk').click();assert.ok($('[data-armed]'));$('[data-armed]').click();await wait(()=>$('#sheet').textContent.includes('non confirmée'));
 assert.equal(a.P.size,121);a.closeSheet();a.renderAlbumBar();a.renderTrash();await a.renderVault();
 assert.deepEqual(errors,[]);console.log('UI OK');w.close();
})().catch(e=>{console.error(e,errors);w.close();process.exitCode=1});

