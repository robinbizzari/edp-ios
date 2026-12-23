const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const s=fs.readFileSync('EDP-iOS/Tri/web/app.js','utf8');
const code=s.slice(s.indexOf('let spLock='),s.indexOf('function spReport('))+s.slice(s.indexOf('async function spFinish('),s.indexOf('async function renderPending('));
async function simulate(n,mode='ok',kind='jpg'){
 const data=new Map(),storage=new Map(),state={},P=new Map();
 let calls=0,j,awake=false,del=0;
 const ctx={performance,importing:false,document:{hidden:false},window:{addEventListener(){},removeEventListener(){}},spState:state,isPh:id=>id.startsWith('ph:'),spSync(){},MorphingProgressButton(){},$:()=>null,fmtLeft:()=>'',fmtSize:String,P,show(){},renderPending(){},spReport(x){j=x},sleep:async()=>{},markDirty(){},stats:{},saveStats(){},closeSheet(){},openSheet(){},renderAll(){},rebuild(){},esc:String,strip:x=>x,importNative:async()=>{},
 DB:{ok:()=>true,put:async(t,x)=>{if(t==='kv')data.set(x.k,structuredClone(x))},get:async(t,k)=>data.get(k),del:async()=>{}},
 localStorage:{getItem:k=>storage.get(k),setItem(k,v){if(mode==='full')throw Error('journal');storage.set(k,v)}},
 async native(t,p){
 if(t==='keepAwake'){awake=p.on;return}
 if(t==='space.pending')return {version:2,batch:mode==='batch'?6:1,count:0,pairs:[]};
 if(t==='space.finish'){assert.equal(p.confirmed,true);assert.equal(p.ids[0],'new0');del++;return mode==='refused'?{error:'cancelled'}:{done:true,count:1,saved:50}}
 assert.equal(t,'space.lot');calls++;
 if(mode==='batch'){
   assert.ok(p.ids.length<=6);
   return {items:Object.fromEntries(p.ids.map(id=>[id,{created:1,new:'new'+id,before:100,after:50}]))}
 }
 assert.equal(p.ids.length,1);
 if(mode==='throw')throw Error('offline');
 if(mode==='missing')return {};
 if(mode==='offline'&&calls===1)return {error:'offline'};
 if(mode==='stop')state.stop=true;
 if(mode==='hidden')ctx.document.hidden=true;
 if(mode==='partial'&&calls===1)return {error:'conversion'};
 if(mode==='partial'&&calls===2)return {before:100,after:99,noGain:p.ids};
 if(mode==='storage'||mode==='access')return {error:mode};
 if(mode==='invalid')return {created:1,new:p.ids[0],before:100,after:110};
 return {created:1,new:'new'+p.ids[0],before:100,after:50}
 }};
 vm.runInNewContext(code+';this.run=runSpace;this.end=spFinish;this.read=spDetails',ctx);
 const list=Array.from({length:n},(_,i)=>({id:'ph:'+i,date:1,albums:[],status:'keep'}));
 list.forEach(p=>P.set(p.id,p));
 await Promise.all([ctx.run(kind,list,false),ctx.run(kind,list,false)]);
 assert.equal(awake,false);assert.equal(j.done,j.failed+j.skip+j.copies);assert.equal(del,0);
 assert.equal((await ctx.read(j)).results.length,j.done);
 if(mode==='batch'){assert.equal(j.copies,n);assert.ok(calls<=Math.ceil(n/5));console.log(n,calls)}
 if(mode==='ok'){assert.equal(j.copies,n);assert.equal(calls,n);assert.equal(j.potential,n*50)}
 if(mode==='partial'){assert.equal(j.failed,1);assert.equal(j.skip,1);assert.equal(j.copies,n-2)}
 if(['throw','missing','invalid'].includes(mode)){assert.equal(j.done,0);assert.equal(calls,1)}
 if(['stop','storage','access','hidden'].includes(mode))assert.equal(j.done,1);
 if(mode==='full')assert.equal(calls,0);
 if(mode==='offline')assert.equal(calls,n+1);
 if(['finish','refused'].includes(mode)){
  P.set('ph:new0',{id:'ph:new0'});await ctx.end([{job:j.job,old:'0',new:'new0',before:100,after:50}],false);
  assert.equal(del,1);assert.equal(ctx.stats.freed||0,mode==='finish'?50:0);
  assert.equal(P.get('ph:new0').status,mode==='finish'?'keep':undefined);
 }
 console.log('OK',kind,n,mode);
}
(async()=>{for(const n of [1,50,500,5000,20001])await simulate(n);
for(const m of ['partial','stop','throw','missing','invalid','full','offline','storage','access','hidden'])await simulate(50,m);
await simulate(9001,'batch');await simulate(20001,'batch');await simulate(50,'ok','bigvid');await simulate(50,'ok','live');await simulate(1,'finish');await simulate(1,'refused')})().catch(e=>{console.error(e);process.exitCode=1});

