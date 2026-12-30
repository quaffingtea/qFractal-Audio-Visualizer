const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const session=new Map(),storage=new Map();
const element=()=>({children:[],click(){return this.onclick()},append(el){this.children.push(el)},replaceChildren(){this.children=[]},
 showModal(){this.open=true},close(){this.open=false}});

function player(volume,dataset={}){
 const page=fs.readFileSync(volume?'Audio Fractal 3D.html':'Audio Fractal.html','utf8');
 const script=page.split('<script>')[1].split('</script>')[0];
 const elements={},controls=[];
 for(const [,tag,attrs,id] of page.matchAll(/<(\w+)([^>]*? id="(\w+)"[^>]*)>/g)){
   const attr=k=>attrs.match(new RegExp(k+'="([^"]*)"'))?.[1]??'';
   const el=elements[id]={...element(),id,value:attr('value'),min:attr('min'),max:attr('max'),dataset:{},
     previousElementSibling:{},setAttribute(){},click(){return this.onclick()},getContext(){return null},contains(){return false}};
   if(tag==='select'){
     const list=page.split('id="'+id+'"')[1].split('</select>')[0];
     el.options=[...list.matchAll(/<option value="([^"]+)"([^>]*)>([^<]+)/g)].map(([,value,attrs,textContent])=>({value,attrs,textContent}));
     el.value=(el.options.find(x=>x.attrs.includes('selected'))??el.options[0]).value;
     Object.defineProperty(el,'selectedOptions',{get(){return el.options.filter(o=>o.value===el.value)}});
   }
   if(tag==='select'||attr('type')==='range')controls.push(el);
 }
 elements.palette.children=[];
 const window={addEventListener(key,fn){this[key]=fn}};
 const ctx=vm.createContext({window,atob,TextEncoder,confirm:()=>true,
   localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},setInterval(){},clearTimeout(){},setTimeout(){},
   sessionStorage:{getItem:key=>session.get(key),setItem:(k,v)=>session.set(k,v)},
   console:{error(e){if(!String(e).includes(volume?'disable':'createProgram'))throw e}},requestAnimationFrame(){},
   document:{body:{classList:{remove(){}}},documentElement:{dataset},createElement:element,getElementById:id=>elements[id],querySelectorAll:s=>s==='select,input[type=range]'?controls:
     s==='label input[type=range]'?controls.filter(el=>!el.options&&el.id!=='volume'&&el.id!=='seek'):[]}});
 vm.runInContext(script,ctx);
 return s=>vm.runInContext(s,ctx);
}
for(const volume of [true,false]){
 const old=player(volume);
 old(`
  seed=237;setTone(3);setChill(false);$('noWobble').click();
  setEffect('glow',true);setEffect('explore',true);setEffect('funnel',false);
  $('world').value='${volume?14:7}';$('movieRate').value='60';
  $('volume').value='31';$('glowStrength').value='86';
  pickPoint(925,320,1200,900);$('zoom').value='235';$('zoom').oninput();
  ${volume?"$('flight').value='127'":"chooseGeometry(true);mirrorCover=false"}
 `);
 const target=old('presetJSON()');
 const fresh=player(volume);
 if(volume){
   const firefox=old(`JSON.stringify({seed,effects,chill,tone,noWobble,framingView,v:document.querySelectorAll('select,input[type=range]').map(e=>[e.id,e.value])})`);
   fresh('window.onpaste({preventDefault(){},clipboardData:{getData:()=>'+JSON.stringify(firefox)+'}})');
   assert.equal(fresh('presetJSON()'),target);
   fresh('seed=1');
   const copied=old(`JSON.stringify({seed,effects,chill,tone,noWobble,framingView,controls:Object.fromEntries([...document.querySelectorAll('select,input[type=range]')].map(e=>[e.id,e.value]))})`);
   fresh('window.onpaste({preventDefault(){},clipboardData:{getData:()=>'+JSON.stringify(copied)+'}})');
 }else fresh('applyPreset('+JSON.stringify(target)+')');
 assert.equal(fresh('presetJSON()'),target);
 fresh('window.pagehide()');
 assert.equal(player(volume)('presetJSON()'),target);
 const broken=JSON.parse(target);
 broken.controls.zoom='99999';broken.seed=4;
 assert.throws(()=>fresh('applyPreset('+JSON.stringify(JSON.stringify(broken))+')'));
 assert.equal(fresh('presetJSON()'),target);
 assert.throws(()=>player(!volume)('applyPreset('+JSON.stringify(target)+')'));
}
console.log('Passed old 3D clipboard transfer, both preset formats, validation and tab reloads');

(async()=>{
 session.clear();
 const saved=JSON.parse(fs.readFileSync('presets/Mandelbrot.json','utf8'));
 const recovery=player(false,{startupPreset:'1',embeddedFields:'1',decoder:'ffmpeg'});
 assert.deepEqual(JSON.parse(recovery('presetJSON()')),saved);
 assert.equal(recovery('useLocalFields()'),false);
 assert.equal(recovery("$('includedOptions').children.length"),2);
 recovery("presetPicker.value='included-1';presetPicker.onchange()");
 assert.deepEqual(JSON.parse(recovery('presetJSON()')),{...saved,raymarch:true});
 assert.equal(recovery("presetPicker.value"),'');
 await recovery("load([{name:'Mandelbrot.json',size:1024,text:async()=>JSON.stringify(bundledPresets[0][1])}])");
 assert.deepEqual(JSON.parse(recovery('presetJSON()')),saved);
 const {seed,effects,chill,tone,noWobble,framingView,controls}=saved;
 const firefox=JSON.stringify({seed,effects,chill,tone,noWobble,framingView,v:Object.entries({...controls,seek:'12.5'})});
 const old=player(false);
 old('window.onpaste({preventDefault(){},clipboardData:{getData:()=>'+JSON.stringify(firefox)+'}})');
 assert.deepEqual(JSON.parse(old('presetJSON()')),saved);
 old('chooseGeometry(true);mirrorCover=false');
 old('applyPreset('+JSON.stringify(firefox)+')');
 assert.equal(old('raymarch&&!mirrorCover'),true);
 for(const volume of [true,false]){
   const run=player(volume);
   await run("presetPicker.value='manage';presetPicker.onchange()");
   assert.equal(run("presetDialog.open"),true);
   assert.equal(run('library.size'),0);
   if(!volume){
     run("$('presetList').children[1].children[0].click()");
     assert.deepEqual(JSON.parse(run('presetJSON()')),{...saved,raymarch:true});
     await run("$('presets').click()");
   }
   await run("seed=123;$('presetName').value='Sleep 🌙';$('storePreset').click()");
   assert.equal(run("library.get('Sleep 🌙').seed"),123);
   assert.equal(run("$('savedOptions').children[0].textContent"),'Sleep 🌙');
   assert.equal(run("'presetPicker' in JSON.parse(presetJSON()).controls"),false);
   const other=player(volume);
   await other("$('presets').click()");
   await run("seed=456;$('presetList').children[0].children[1].click()");
   assert.equal(run("library.get('Sleep 🌙').seed"),456);
   await other("changePreset('Stale','new')");
   assert.match(other("$('presetStatus').textContent"),/changed elsewhere/);
   const fresh=player(volume);
   await fresh('readingLibrary');
   assert.equal(fresh("$('savedOptions').children.length"),1);
   fresh("presetPicker.value='saved-0';presetPicker.onchange()");
   assert.equal(fresh('seed'),456);
   fresh('seed=1');
   await fresh("$('presets').click()");
   fresh("$('presetList').children[0].children[0].click()");
   assert.equal(fresh('seed'),456);
   await fresh("$('presets').click()");
   await fresh("$('presetList').children[0].children[2].click()");
   assert.equal(fresh('library.size'),0);
   assert.equal(fresh("$('savedOptions').hidden"),true);
   assert.equal(fresh("$('savedOptions').children.length"),0);
 }
 console.log('Passed dropdown startup, selection, JSON drops, both recovery modes, save, update, conflict, reload and delete');
})().catch(err=>{console.error(err);process.exitCode=1});
