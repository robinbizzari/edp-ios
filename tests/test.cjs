const fs=require('node:fs'),assert=require('node:assert/strict'),{JSDOM}=require('jsdom'),{indexedDB}=require('fake-indexeddb');
const file=name=>fs.readFileSync('EDP-iOS/Tri/web/'+name,'utf8');
const dom=new JSDOM(file('index.html'),{url:'https://tri.test/',runScripts:'outside-only',pretendToBeVisual:true});
const w=dom.window,d=w.document,$=sel=>d.querySelector(sel);
const wait=async cond=>{for(let i=0;i<200;i++){if(cond())return;await new Promise(r=>setTimeout(r,10))}throw Error('délai '+d.querySelector('#sheet').textContent.slice(0,120))};
let calls=0,pairs=[],errors=[];
w.addEventListener('error',e=>errors.push(e.message));
Object.assign(w,{indexedDB,scrollTo(){},matchMedia:()=>({matches:false}),ResizeObserver:class{observe(){}disconnect(){}unobserve(){}},IntersectionObserver:class{observe(){}disconnect(){}unobserve(){}},TriNative:{isNative:true,platform:'ios',call:async(t,p)=>{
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
w.HTMLCanvasElement.prototype.getContext=()=>({});w.eval(file('app.js').replace(/\r/g,'').replace('init();\n})();','window.readyTri=init();window.api={openPile,confirmSheet,importNative,spaceSheet,show,addRecord,rebuild,renderAll,closeSheet,P,S,renderAlbumBar,renderTrash,renderVault};\n})();'));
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
 w.Element.prototype.setPointerCapture=()=>{}; // Synthetic pointers have no OS capture in jsdom.
 let confirmed=0;
 const down=()=>new w.PointerEvent('pointerdown',{button:0,pointerId:4,isPrimary:true,bubbles:true});
 a.confirmSheet('Test','Test','Supprimer',()=>{confirmed++;a.closeSheet()});
 $('#cfOk').dispatchEvent(down());
 assert.equal($('#cfOk').textContent,'Maintenir…');
 $('#cfOk').dispatchEvent(new w.PointerEvent('pointerup',{pointerId:4}));
 await new Promise(r=>setTimeout(r,1020));assert.equal(confirmed,0);
 $('#cfOk').dispatchEvent(down());await wait(()=>confirmed===1);assert.equal(confirmed,1);
 a.openPile('all');
 $('#pileSearch button').click();assert.equal(d.activeElement.id,'pileQuery');
 $('#pileQuery').value='120.jpg';$('#pileQuery').dispatchEvent(new w.Event('input'));
 await wait(()=>$('#pileGrid')._ids.length===1);assert.equal($('#pileGrid')._ids[0],'ph:120');
 $('#pileSearch [data-clear]').click();assert.equal($('#pileGrid')._ids.length,121);
 for(const v of ['home','trash','dups','albums','home'])a.show(v);
 assert.equal(d.querySelectorAll('.tab-lens').length,1);
 const original=w.TriNative.call;
 w.TriNative.call=async(t,p)=>t==='photos.list'?{granted:true,limited:false,assets:[],count:120}:original(t,p);
 assert.equal(await a.importNative({quiet:true}),false);assert.equal(a.P.size,121);
 w.TriNative.call=original;
 assert.deepEqual(errors,[]);console.log('UI OK');w.close();
})().catch(e=>{console.error(e,errors);w.close();process.exitCode=1});



