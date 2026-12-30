// A preset contains only player controls. Keep the playhead, files and
// temporary rendering state local to the current track.
const presetEdition=$('flight')?'3D':'2D';
const presetKey='audio-fractal.'+presetEdition+'.v1';
const presetInputs=[...document.querySelectorAll('select,input[type=range]')].filter(e=>e.id!=='seek'&&e.id!=='presetPicker');
function presetJSON(){
 const controls=Object.fromEntries(presetInputs.map(e=>[e.id,e.value]));
 const geometry=presetEdition==='2D'?{raymarch,mirrorCover}:{};
 return JSON.stringify({edition:presetEdition,version:1,seed,effects,chill,tone,noWobble,framingView,controls,...geometry});
}
function applyPreset(text){
 if(exporting||loading||picking)throw Error('Finish the current operation before loading settings.');
 if(text.length>32768)throw Error('Preset is too large.');
 const p=JSON.parse(text);
 const invalid=()=>{throw Error('Invalid Audio Fractal settings.')};
 const bool=b=>typeof b==='boolean';
 // Firefox's copy() helper serializes an object directly. Accept the
 // compact list of control pairs from the one-time recovery command.
 if(Array.isArray(p?.v)&&!p.controls)p.controls=Object.fromEntries(p.v);
 if(!p?.controls||!p.effects||!p.framingView)invalid();
 // Older tabs can copy their controls directly from the developer console.
 const edition=p.edition??('flight' in p.controls?'3D':'2D');
 if(edition!==presetEdition)throw Error('These settings belong to the '+edition+' player.');
 if((p.version??1)!==1||!Number.isInteger(p.seed)||p.seed<1||p.seed>999||
    !Number.isInteger(p.tone)||p.tone<0||p.tone>3||
    ![p.chill,p.noWobble,...Object.keys(effects).map(k=>p.effects[k])].every(bool))invalid();
 // The old clipboard command captured sliders but omitted these toggles.
 if(edition==='2D'&&p.version===undefined){
   if(p.raymarch===undefined)p.raymarch=raymarch;
   if(p.mirrorCover===undefined)p.mirrorCover=mirrorCover;
 }
 if(edition==='2D'&&(!bool(p.raymarch)||!bool(p.mirrorCover)))invalid();
 const {anchor,offset,scale}=p.framingView;
 const pair=v=>Array.isArray(v)&&v.length===2&&v.every(x=>Number.isFinite(x)&&Math.abs(x)<1000);
 if(!pair(anchor)||!pair(offset)||!Number.isFinite(scale)||Math.abs(scale-100/Number(p.controls.zoom))>1e-6)invalid();
 // Validate all values before mutating controls. Only known input IDs
 // can receive values, even when the file contains additional fields.
 for(const el of presetInputs){
   const v=p.controls[el.id];
   if(typeof v!=='string'||!v.length)invalid();
   if(el.options){
     if(!Array.from(el.options).some(option=>option.value===v))invalid();
   }else if(!Number.isInteger(+v)||+v<Number(el.min||0)||+v>Number(el.max||100))invalid();
 }
 const resume=playing;
 if(resume)stop();
 for(const el of presetInputs){
   el.value=p.controls[el.id];
   if(el.id!=='volume'||gain)el.oninput?.();
 }
 // Updating the zoom slider moves the pivot, so restore the saved
 // coordinates afterwards. Chill sliders also enable Chill on input.
 Object.assign(framingView,{anchor,offset,scale});
 $('pointName').textContent=anchor.some(Boolean)||offset.some(Boolean)?'Picked':'Centre';
 seed=p.seed;
 for(const name of Object.keys(effects))setEffect(name,p.effects[name]);
 if(noWobble!==p.noWobble)$('noWobble').click();
 setTone(p.tone);setChill(p.chill);
 if(edition==='2D'){mirrorCover=p.mirrorCover;chooseGeometry(p.raymarch)}
 worldChanged();
 camera=null;chillMix=+chill;wobbleMix=+!noWobble;exploreMix=+effects.explore;
 if(resume)play();
}
function loadPreset(text,name){
 try{
   applyPreset(text);
   if($('presetDialog').open)$('presetDialog').close();
   say((name||'Settings restored')+' · '+$('world').selectedOptions[0].textContent+' · Seed '+seed);
 }catch(e){presetError(e instanceof SyntaxError?'Could not read preset JSON.':e.message)}
}
$('savePreset').onclick=()=>{
 const link=document.createElement('a');
 link.download='Audio Fractal '+presetEdition+' - '+$('world').selectedOptions[0].textContent+' - '+seed+'.json';
 link.href=URL.createObjectURL(new Blob([presetJSON()],{type:'application/json'}));
 link.click();
 setTimeout(()=>URL.revokeObjectURL(link.href),30000);
};
$('loadPreset').onclick=()=>$('presetFile').click();
$('presetFile').onchange=async e=>{
 const file=e.target.files[0];
 e.target.value='';
 if(file)await importPresetFile(file);
};
async function importPresetFile(file){
 if(file.size>32768)return presetError('Preset is too large.');
 try{loadPreset(await file.text())}catch{presetError('Could not read the preset file.')}
}
window.onpaste=e=>{
 const text=e.clipboardData?.getData('text/plain')?.trim();
 if(!text?.startsWith('{')||!text.includes('"framingView"')||!text.includes('"effects"'))return;
 e.preventDefault();
 loadPreset(text);
};
const bundledPresets=[/*BUNDLED_PRESETS*/];
const presetDialog=$('presetDialog');
const libraryKey=presetKey+'.library';
let libraryText='[]',library=new Map(),libraryBusy=false;
function presetError(message){
 if(presetDialog.open)$('presetStatus').textContent=message;
 else say(message,6000);
}
async function libraryStorage(next){
 if(nativeDecoder){
   const response=await fetch('/presets',{method:'POST',headers:{'X-Preset-Edition':presetEdition},
     body:next===undefined?'':libraryText+'\n'+next});
   const text=await response.text();
   if(!response.ok)throw Error(text||'Cannot access the preset library.');
   return text;
 }
 const current=localStorage.getItem(libraryKey)??'[]';
 if(next===undefined)return current;
 if(current!==libraryText)throw Error('Settings changed elsewhere. Reopen Presets.');
 localStorage.setItem(libraryKey,next);
 return next;
}
// This select is a command menu. Reset it after each choice so the
// same preset can be recalled again after editing any of its settings.
const presetPicker=$('presetPicker');
const choices=new Map();
function refreshPicker(){
 choices.clear();
 function fill(group,entries,prefix){
   group.replaceChildren();
   group.hidden=!entries.length;
   for(const [index,entry] of entries.entries()){
     const option=document.createElement('option');
     option.value=prefix+index;
     option.textContent=entry[0];
     choices.set(option.value,entry);
     group.append(option);
   }
 }
 fill($('savedOptions'),[...library],'saved-');
 fill($('includedOptions'),bundledPresets,'included-');
 presetPicker.value='';
}
presetPicker.onchange=()=>{
 const action=presetPicker.value;
 presetPicker.value='';
 if(action==='manage')return $('presets').click();
 if(action==='import')return $('loadPreset').click();
 if(action==='export')return $('savePreset').click();
 const entry=choices.get(action);
 if(entry)loadPreset(JSON.stringify(entry[1]),entry[0]);
};

function listPresets(){
 const list=$('presetList');
 list.replaceChildren();
 function row(name,data,builtIn){
   const container=document.createElement('div');
   container.className='row';
   const button=(label,action,style='')=>{
     const b=document.createElement('button');
     b.textContent=label;b.className=style;b.onclick=action;
     container.append(b);
   };
   button(name,()=>loadPreset(JSON.stringify(data),name),'applyPreset');
   if(builtIn){
     const label=document.createElement('small');label.textContent='Included';container.append(label);
   }else{
     button('Update',()=>changePreset(name,'update'));
     button('Delete',()=>changePreset(name,'delete'),'removePreset');
   }
   list.append(container);
 }
 for(const [name,data] of library)row(name,data,false);
 for(const [name,data] of bundledPresets)row(name,data,true);
}
async function changePreset(name,action){
 if(libraryBusy)return;
 if(!name)return presetError('Enter a preset name.');
 if(action==='new'&&(library.has(name)||bundledPresets.some(([n])=>n===name)))
   return presetError('Choose a different name or update the saved preset.');
 if(action==='update'&&!confirm('Replace “'+name+'” with current settings?'))return;
 if(action==='delete'&&!confirm('Delete “'+name+'”?'))return;
 const entries=new Map(library);
 if(action==='delete')entries.delete(name);
 else entries.set(name,JSON.parse(presetJSON()));
 const next=JSON.stringify([...entries]);
 if(new TextEncoder().encode(next).length>1024*1024)return presetError('Library full. Export settings or delete an old preset.');
 libraryBusy=true;
 try{
   libraryText=await libraryStorage(next);
   library=entries;
   refreshPicker();
   $('presetName').value='';
   listPresets();
   $('presetStatus').textContent=(action==='delete'?'Deleted ':'Saved ')+name;
 }catch(e){presetError(e.message)}
 finally{libraryBusy=false}
}
$('storePreset').onclick=()=>changePreset($('presetName').value.trim(),'new');
$('presetName').onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();$('storePreset').click()}};
$('closePresets').onclick=()=>presetDialog.close();
// Read at startup so the first dropdown click already has saved names.
// A dialog opened during that read can share the in-flight request.
let readingLibrary;
function refreshLibrary(){
 if(readingLibrary)return readingLibrary;
 readingLibrary=libraryStorage().then(text=>{
   const entries=JSON.parse(text);
   if(!Array.isArray(entries)||!entries.every(e=>Array.isArray(e)&&typeof e[0]==='string'&&e[1]?.edition===presetEdition))
     throw Error('Could not read this library. Import a JSON backup instead.');
   libraryText=text;
   library=new Map(entries);
   refreshPicker();
 }).finally(()=>{readingLibrary=null});
 return readingLibrary;
}
$('presets').onclick=async()=>{
 if(exporting||loading||libraryBusy||presetDialog.open)return;
 showPanel(null);$('chillTab').open=false;
 $('presetLocation').textContent=presetEdition+' · '+(nativeDecoder?'Saved on this computer':'Saved in this browser')+' · Click a name to apply';
 $('presetName').value='';
 $('presetStatus').textContent='Loading…';
 $('storePreset').disabled=true;
 listPresets();
 presetDialog.showModal();
 libraryBusy=true;
 try{
   await refreshLibrary();
   listPresets();
   $('storePreset').disabled=false;
   $('presetStatus').textContent=library.size||bundledPresets.length?'':'No saved presets yet.';
 }catch(e){presetError(e.message)}
 finally{libraryBusy=false}
};
refreshPicker();
// Storage may be disabled on file URLs. Included presets and JSON
// import still work. Show any persistence error in the manager.
refreshLibrary().catch(()=>{});
// sessionStorage follows a reload in this tab. The FFmpeg launcher uses
// a new port each time, so use a portable preset to cross that boundary.
window.addEventListener?.('pagehide',()=>{
 try{sessionStorage.setItem(presetKey,presetJSON())}catch{ /* Storage disabled. */ }
});
let restoredSession=false;
try{
 const saved=sessionStorage.getItem(presetKey);
 if(saved){applyPreset(saved);restoredSession=true}
}catch{ /* Old or unavailable session storage. */ }
if(!restoredSession&&document.documentElement?.dataset?.startupPreset&&bundledPresets.length)
 loadPreset(JSON.stringify(bundledPresets[0][1]));
