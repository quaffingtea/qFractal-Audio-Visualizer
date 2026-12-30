// Run with node tests/player.cjs [mono-16-bit-PCM.wav]. Emulate browser I/O,
// exercising the actual packaged script, WebAssembly, queue and WAV writer.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const page=fs.readFileSync('Audio Fractal.html','utf8');
const script=page.split('<script>')[1].split('</script>')[0];
const elements=Object.create(null);
for(const [,id,attrs] of page.matchAll(/ id="(\w+)"([^>]*)>/g))
 elements[id]={replaceChildren(){},append(){},value:attrs.match(/value="(\d+)"/)?.[1],hidden:attrs.includes(' hidden'),getContext:()=>null,dataset:{},
   setAttribute(k,v){this[k]=v},click(){this.onclick()},focus(){this.focused=true}};
const funnelSliders=[elements.funnelIntensity,elements.funnelDepth,elements.funnelSuction,
  elements.funnelIrregularity,elements.funnelRelief];
const sliders=[elements.explorePreserve,elements.glowStrength,elements.clarity,elements.cohesion,elements.bassStrength,...funnelSliders,elements.rayPreserve];
for(const slider of sliders)slider.previousElementSibling={};
elements.chillPanel.contains=()=>false;
elements.palette.children=[0,1,2,3].map(tone=>({dataset:{tone},setAttribute(k,v){this[k]=v}}));
const methods=[...page.matchAll(/<option value="(\d+)" data-hint="([^"]+)">([^<]+)<\/option>/g)]
  .map(([,value,hint,textContent])=>({value,dataset:{hint},textContent}));
assert.equal(methods.length,14);
elements.world={
  selectedIndex:0,
  get value(){return methods[this.selectedIndex].value},
  get selectedOptions(){return [methods[this.selectedIndex]]}
};
Object.assign(elements.layers,{value:5});
elements.mix.value=54;elements.chaos.value=45;elements.volume.value=72;
let saved,inputs=[],image,filename;
class AudioContext{
 sampleRate=44100;currentTime=0;state='running';
 resume(){}
 createBufferSource(){return {connect(){},start(){},stop(){}}}
 createBuffer(){return {copyToChannel(data){inputs.push(data.slice())}}}
 createAnalyser(){return {connect(){}}}
 createGain(){return {gain:{},connect(){}}}
 decodeAudioData(){
   let pcm=new Float32Array(15000);
   if(process.argv[2]){
     const raw=fs.readFileSync(process.argv[2]);
     const offset=raw.indexOf('data')+8;
     const shorts=new Int16Array(raw.buffer,raw.byteOffset+offset,raw.readUInt32LE(offset-4)/2);
     pcm=Float32Array.from(shorts,x=>x/32768);
   }else pcm[123]=.8;
   return {getChannelData:()=>pcm,numberOfChannels:1,length:pcm.length,duration:pcm.length/44100}
 }
}
const context=vm.createContext({
 assert,Math,AudioContext,window:{},atob,Blob,requestAnimationFrame(){},setInterval(){},
 clearTimeout(){},setTimeout(fn,ms){if(ms===0)fn()},
 URL:{createObjectURL(blob){saved=blob;return 'wav'}},
 createImageBitmap(art){image=art;return {close(){}}},
 console:{error(e){if(!String(e).includes("createProgram"))throw e}},
 document:{body:{classList:{remove(){}}},getElementById:id=>elements[id],
 querySelectorAll:q=>q==='#palette button'?elements.palette.children:
   q==='label input[type=range]'?sliders:[],createElement:()=>({click(){filename=this.download}})}
});
vm.runInContext(script,context);
const run=code=>vm.runInContext(code,context);
(async()=>{
 // The same impulse must travel one sample outward per 40 ms,
 // independently of how many frames were drawn in between.
 run(`{
   steps=25;
   timeline=new Float32Array(20*stride);
   for(let j=2;j<20;j++)timeline[j*stride+7]=.28;
   assert(Math.abs(readWake(.08)[0]-1)<.00001);
   assert(readWake(.08,0).every(x=>x===0));
   assert(Math.abs(readWake(.32)[12]-1)<.00001);
   assert(readWake(.32)[0]===0);
   // The leading edge starts at the lip and moves toward the throat.
   timeline[2*stride+21]=1;
   assert.equal(readPressure(.08)[0],1);
   assert(readPressure(.08).slice(3).every(x=>x===0));
   const front=readPressure(.20).slice();
   assert(front[0]===0&&Math.abs(front[6]-1)<.00001);
   assert(Math.abs(readPressure(.38)[15]-1)<.00001);
   assert.deepEqual(readPressure(.20),front);
   // Rapid alternation should disappear without shifting a steady ramp.
   timeline=new Float32Array(200*stride);
   for(let j=0;j<200;j++){
     timeline[j*stride]=j/steps;
     timeline[j*stride+7]=j*3/steps;
     timeline[j*stride+2]=j%2;
     for(let i=9;i<=12;i++)timeline[j*stride+i]=j%2;
     timeline[j*stride+15]=j*.01;
     timeline[j*stride+16]=j%2;
     timeline[j*stride+21]=j%2;
     timeline[j*stride+22]=j%2;
     timeline[j*stride+23]=j/steps;
   }
   assert.deepEqual(visualScore(4,0,1),readScore(4));
   const hit=visualScore(4.04,0,1);
   const steady=visualScore(4.04,0,1,0);
   assert(hit.slice(9,13).every(v=>v===1));
   assert(steady.slice(9,13).every(v=>v===0));
   assert(Math.abs(steady[2]-.5)<.001);
   for(const i of distances)assert.equal(steady[i],hit[i]);
   assert.deepEqual(visualScore(4.04,0,1,1),hit);
   assert.equal(smoothScore(4.04,1)[16],hit[16]);
   assert.equal(hit[21],1);
   assert.equal(steady[21],hit[21]);
   assert(Math.abs(smoothScore(4.04,1)[21]-.5)<.001);
   assert(Math.abs(smoothScore(4.04,1)[22]-.5)<.001);
   // A live edit changes only future travel. Turning off suction keeps
   // the distance gained and restores the original zoom rate.
   assert.equal(visualScore(4,0,1,1,.5)[7],12);
   assert.equal(visualScore(5,0,1,1,.5)[7],15.5);
   assert.equal(visualScore(5,0,1,1,0)[7],15.5);
   assert.equal(visualScore(6,0,1,1,0)[7],18.5);
   camera=null;
   assert.equal(visualScore(4,0,1)[7],12);
   // Silence or a zero slider bypasses projection. The slider caps the
   // camera angle while the soundtrack sets the excursion within it.
   assert.equal(bassProjection(0,1)[0],0);
   assert.equal(bassProjection(1,0)[0],0);
   const fov=(bass,strength)=>Math.atan(bassProjection(bass,strength)[1])*360/Math.PI;
   assert(Math.abs(fov(1,1)-150)<1e-6);
   assert(Math.abs(fov(1,.5)-105)<1e-6);
   assert(fov(.2,1)<fov(.6,1)&&fov(.6,1)<fov(.9,1));
   const calm=visualScore(4,.9,.22);
   assert(Math.abs(calm[2]-.5)<.001 && calm[10]<.01);
   assert.equal(calm[7],12);
   assert(Math.abs(visualScore(5,.9,.22)[7]-12.66)<.00001);
   assert(Math.abs(visualScore(5,0,1)[7]-12.66)<.00001);
   assert(Math.abs(visualScore(6,0,1)[7]-15.66)<.00001);
   route=planRoute();
   assert(Math.abs(routeScore(routePosition(4))[0]-4)<.05);
   const spec=locate(0,4,3);
   assert.deepEqual(locate(0,4,3),spec);
   for(let j=0;j<200;j++)timeline[j*stride+18]=.13;
   assert.notDeepEqual(locate(0,4,3),spec);
   for(let j=0;j<200;j++)timeline[j*stride+18]=0;
   for(let j=0;j<200;j++)timeline[j*stride+4]=.34;
   assert.notDeepEqual(locate(0,4,3),spec);
   for(let mode=8;mode<14;mode++){
     const region=locate(0,mode,1);
     assert.equal(region[0],mode-8);
     const bytes=embeddedRegion(region);
     assert.equal(bytes.length,65536);
     assert(bytes.some(v=>v!==bytes[0]));
   }
   // A narrow cluster should be one accelerated crossing, centred
   // on its strongest change. A second phrase must get a new region.
   timeline[50*stride+17]=.65;
   timeline[56*stride+17]=.48;
   timeline[102*stride+17]=.91;
   route=planRoute();
   assert.equal(routePosition(2),.5);
   assert.equal(routePosition(102/steps),1.5);
   assert(route.every((v,i)=>Number.isFinite(v)&&(!i||v>=route[i-1])));
   assert(route[53]-route[47]>route[75]-route[69]);
   const chosen=locate(1,4,3);
   const samples=Array.from({length:48},(_,i)=>locate(i,4,3));
   assert.deepEqual(new Set(samples.map(s=>s[0])),new Set([0,1,2,3,4,5]));
   assert.deepEqual(new Set(samples.map(s=>s[3])),new Set([0,1,2,3,4,5]));
   for(const [id,u,v,level] of samples){
     const edge=regionSpan(id,level)*64-.5;
     for(const c of [u,v])assert(c>=edge&&c<=65536-edge);
   }
   assert.deepEqual(locate(1,4,3),chosen);
   camera=null;
   timeline=undefined;
 }`);
 const blank=new Uint8Array(64*64*4);
 const marked=blank.slice();
 for(let y=21;y<43;y++)for(let x=21;x<43;x++)marked[4*(64*y+x)]=120;
 context.blank=blank;context.marked=marked;
 assert(run('structureMap(blank).every(v=>v===0)'));
 assert(run('structureMap(marked)[21*64+25]>structureMap(marked)[0]'));
 const jpg=[255,216,255,1,2,3];
 const audio=new File([Uint8Array.from([73,68,51,3,0,0,0,0,0,16,65,80,73,67,0,0,0,6,0,0,...jpg])],'song.mp3',{type:'audio/mpeg'});
 const pic=new File(['picture'],'picture.png',{type:'image/png'});
 context.song=audio;context.pic=pic;
 await run('load([song])');
 elements.preserve.value=0;
 const settings=run('config()');
 assert(run('!chill&&!effects.explore&&!noWobble'));
 assert(elements.explorePanel.hidden);
 assert.equal(elements.explorePreserve.previousElementSibling.textContent,'0%');
 elements.chillTab.open=true;
 elements.explore.click();
 assert(run('effects.explore')&&!elements.explorePanel.hidden&&!elements.chillTab.open);
 assert.equal(elements.exploreSettings['aria-expanded'],'true');
 elements.explorePreserve.value=65;
 elements.explorePreserve.oninput();
 assert.equal(elements.explorePreserve.previousElementSibling.textContent,'65%');
 assert.equal(elements.preserve.value,0);
 assert.deepEqual(run('config()'),settings);
 elements.sky.onclick();
 assert(elements.explorePanel.hidden&&run('effects.explore&&!chill'));
 elements.exploreSettings.click();
 assert(!elements.explorePanel.hidden&&run('effects.explore'));
 elements.glow.click();
 assert(elements.explorePanel.hidden&&!elements.glowPanel.hidden&&run('effects.glow&&effects.explore'));
 assert.equal(elements.glowStrength.previousElementSibling.textContent,'65%');
 assert(elements.bassPanel.hidden&&!run('effects.bass'));
 assert.equal(elements.bassStrength.previousElementSibling.textContent,'60%');
 elements.bass.click();
 assert(!elements.bassPanel.hidden&&elements.glowPanel.hidden);
 assert(run('effects.bass&&effects.glow&&effects.explore&&!chill'));
 assert.equal(elements.bassSettings['aria-expanded'],'true');
 assert(elements.funnelPanel.hidden&&!run('effects.funnel'));
 elements.funnel.click();
 assert(!elements.funnelPanel.hidden&&elements.bassPanel.hidden);
 assert(run('effects.funnel&&effects.bass&&effects.glow&&effects.explore&&!chill'));
 assert.deepEqual(funnelSliders.map(x=>x.previousElementSibling.textContent),['75%','65%','55%','35%','20%']);
 assert(elements.raySettings.hidden&&elements.rayMapping.hidden&&run('!raymarch'));
 elements.raymarch.click();
 assert(!elements.raySettings.hidden&&elements.projectionHint.hidden&&run('raymarch'));
 assert.equal(elements.rayPreserve.previousElementSibling.textContent,'65%');
 assert.equal(elements.raymarch['aria-pressed'],'true');
 assert(!elements.rayMapping.hidden);
 assert.equal(elements.rayMirror['aria-pressed'],'true');
 const cameraAt=()=>run("rayCamera(readScore(.15),1,funnelSettings(),bassProjection(.4,1),3,value('world'))");
 const projected=cameraAt();
 assert.equal(projected.projector[1],.65);
 assert(projected.framing.every(Number.isFinite));
 assert(Math.hypot(...projected.mirrorFrame.slice(2))>0);
 elements.raySingle.click();
 assert.equal(elements.rayMirror['aria-pressed'],'false');
 assert.equal(elements.raySingle['aria-pressed'],'true');
 const single=cameraAt();
 assert(single.mirrorFrame.every(x=>x===0));
 assert.deepEqual(single.tunnel,projected.tunnel);
 assert.deepEqual(single.eyeOffset,projected.eyeOffset);
 assert.deepEqual(single.framing,projected.framing);
 elements.rayMirror.click();
 const previousMethod=elements.world.selectedIndex;
 elements.world.selectedIndex=methods.findIndex(m=>m.value==='0');
 elements.world.onchange();
 assert(elements.rayMapping.hidden&&cameraAt().mirrorFrame.every(x=>x===0));
 elements.world.selectedIndex=previousMethod;
 elements.world.onchange();
 assert(!elements.rayMapping.hidden);
 assert.deepEqual(cameraAt(),projected);
 elements.rayPreserve.value=0;
 elements.rayPreserve.oninput();
 const unprotected=cameraAt();
 assert.equal(unprotected.projector[1],0);
 assert.deepEqual(projected.tunnel,unprotected.tunnel);
 assert.deepEqual(projected.framing,unprotected.framing);
 assert.deepEqual(projected.eyeOffset,unprotected.eyeOffset);
 // On both sides of an alignment point the projector stays put while
 // the camera moves. Check this independently of playback and seeks.
 run(`{
   const stop=6*1.3;
   const pose=wallProjection(stop,3,true);
   assert(Math.abs(pose.eyeOffset[2])<1e-10);
   for(const shift of [-.15,.15]){
     const moved=wallProjection(stop+shift,3,true);
     assert.deepEqual(moved.framing,pose.framing);
     assert.deepEqual(moved.mirrorFrame,pose.mirrorFrame);
     assert(Math.abs(moved.eyeOffset[2]-shift)<1e-10);
     // A fixed wall point has a different camera depth but unchanged
     // depth in the projector's frame.
     assert(Math.abs((2-shift)+moved.eyeOffset[2]-2)<1e-10);
   }
   const next=wallProjection(stop+1.3,3,true);
   assert.notDeepEqual(next.framing,pose.framing);
   assert.notDeepEqual(next.mirrorFrame,pose.mirrorFrame);
   assert.deepEqual(wallProjection(stop,3,true),pose);
 }`);
 assert.equal(elements.explorePreserve.value,65);
 assert.equal(elements.preserve.value,0);
 assert.deepEqual(run('config()'),settings);
 const initial=[...run('funnelSettings()')];
 elements.funnelIntensity.value=0;
 assert(run('funnelSettings().slice(0,2).every(x=>x===0)'));
 elements.funnelIntensity.value=75;
 assert.deepEqual([...run('funnelSettings()')],initial);
 context.window.onkeydown({code:'KeyU',repeat:true});
 assert(run('effects.funnel'));
 context.window.onkeydown({code:'KeyU'});
 assert(!run('effects.funnel')&&elements.funnelPanel.hidden);
 elements.funnelSettings.click();
 assert.equal(elements.funnelSettings['aria-expanded'],'true');
 assert(run('raymarch')&&!elements.raySettings.hidden);
 elements.projection.click();
 assert(elements.raySettings.hidden&&elements.rayMapping.hidden&&!elements.projectionHint.hidden&&!run('raymarch'));
 assert.equal(elements.projection['aria-pressed'],'true');
 elements.funnel.click();
 elements.bassSettings.click();
 for(const slider of sliders.slice(1)){
   slider.value=79;
   slider.oninput();
   assert.equal(slider.previousElementSibling.textContent,'79%');
 }
 assert.deepEqual(run('config()'),settings);
 context.window.onkeydown({code:'KeyB',repeat:true});
 context.window.onkeydown({code:'KeyB',ctrlKey:true});
 assert(run('effects.bass'));
 context.window.onkeydown({code:'KeyB'});
 assert(!run('effects.bass')&&elements.bassPanel.hidden);
 assert.equal(elements.bass['aria-pressed'],'false');
 elements.bassSettings.click();
 assert(run('effects.bass')&&!elements.bassPanel.hidden);
 assert.equal(elements.bassStrength.value,79);
 elements.bass.click();
 elements.exploreSettings.click();
 assert(!elements.explorePanel.hidden&&elements.glowPanel.hidden&&run('effects.glow&&effects.explore'));
 context.window.onkeydown({code:'KeyG'});
 assert(!run('effects.glow')&&elements.glowPanel.hidden);
 context.window.onkeydown({code:'Escape'});
 assert(elements.explorePanel.hidden&&elements.exploreSettings.focused&&run('effects.explore'));
 elements.explore.click();
 assert(!run('effects.explore')&&elements.explorePanel.hidden);
 assert.equal(elements.explorePreserve.value,65);
 context.window.onkeydown({code:'KeyW'});
 assert(run('noWobble&&!chill&&!effects.explore'));
 assert.equal(elements.noWobble['aria-pressed'],'true');
 context.window.onkeydown({code:'KeyW',repeat:true});
 context.window.onkeydown({code:'KeyW',ctrlKey:true});
 assert(run('noWobble'));
 for(const button of elements.palette.children){
   button.onclick();
   assert(run('chill'));
   assert.equal(run('tone'),button.dataset.tone);
 }
 context.window.onkeydown({code:'KeyE'});
 assert(run('chill&&effects.explore&&noWobble'));
 assert(elements.explorePanel.hidden);
 assert.deepEqual(run('config()'),settings);
 elements.noWobble.click();
 assert(run('chill&&effects.explore&&!noWobble'));
 assert.equal(elements.noWobble['aria-pressed'],'false');
 context.window.onkeydown({code:'KeyC'});
 assert(run('!chill&&effects.explore'));
 elements.explore.click();
 assert(run('!effects.explore'));
 elements.preserve.value=100;
 assert.deepEqual(run('config()'),settings);
 assert.deepEqual([...new Uint8Array(await image.arrayBuffer())],jpg);
 assert(run('playing'));
 assert.equal(run('stride'),24);
 for(const t of ['0','0.15','frameCount/ctx.sampleRate']){
   const frame=run('readScore('+t+')');
   assert.equal(frame.length,24);
   assert(frame[16]>=0 && frame[16]<=1);
   assert(frame[21]>=0 && frame[21]<=1);
   assert(frame[22]>=0 && frame[22]<=1 && frame[23]>=0);
   assert(frame.every(Number.isFinite));
   assert(frame[13]>=0 && frame[13]<=1 && frame[14]>=0 && frame[14]<=1 && frame[15]>=0);
   assert(frame[8]>=0 && frame[8]<=1 && frame[9]>=0 && frame[9]<=1);
 }
 const trail=run('readWake(.15).slice()');
 assert.equal(trail.length,32);
 assert(trail.every(Number.isFinite));
 assert(trail.slice(8).every(v=>v===0));
 run('readWake(.25)');
 assert.deepEqual(run('readWake(.15)'),trail);
 await run('load([pic,song])');
 assert.equal(image,pic);
 await elements.save.onclick();
 const out=Buffer.from(await saved.arrayBuffer());
 assert.equal(out.length,44+run('frameCount')*4);
 assert.equal(out.toString('ascii',0,4),'RIFF');
 for(let i=0;i<2048;i++)for(let ch=0;ch<2;ch++)
   assert.equal(out.readInt16LE(44+4*i+2*ch),Math.round(inputs[ch][i]*32767)||0);
 assert(out.subarray(44).some(x=>x));
 if(!process.argv[2]){
   const outputs=new Set();
   for(let i=0;i<methods.length;i++){
     context.window.onkeydown({code:'Digit'+(i%8+1),shiftKey:i>=8,preventDefault(){}});
     assert.equal(run('config()[6]'),+methods[i].value);
     run('cursor=0;play()');
     const expected=run('block(0,config()).slice()');
     await elements.save.onclick();
     assert(filename.endsWith(methods[i].textContent+'.wav'));
     const result=Buffer.from(await saved.arrayBuffer());
     for(let j=0;j<2048;j++)
       assert.equal(result.readInt16LE(44+4*j),Math.round(expected[j]*32767)||0);
     outputs.add(result.toString('base64'));
   }
   assert.equal(outputs.size,11);
 }
 console.log('Passed cover selection, playback and export ('+out.length+' bytes)');
 // Exercise the packaged WebGL orchestration separately from audio. The
 // volume must survive interrupted preparation and a change of viewport.
 const slices=[],sizes=[];
 const renderer=new Proxy({
   FRAMEBUFFER_COMPLETE:1,checkFramebufferStatus:()=>1,
   getShaderParameter:()=>true,getProgramParameter:()=>true,
   createProgram:()=>({}),getUniformLocation:(_,name)=>name,
   framebufferTextureLayer(...args){slices.push(args.at(-1))},
   texImage2D(...args){sizes.push(args.slice(3,5))}
 },{get:(target,key)=>target[key]??(()=>{})});
 elements.sky.getContext=()=>renderer;
 const graphics=vm.createContext({
   window:{},document:context.document,console,atob,requestAnimationFrame(){},setInterval(){}
 });
 vm.runInContext(script,graphics);
 const render=code=>vm.runInContext(code,graphics);
 render(`
   const frame=(mode=4)=>traceWalls(481,321,mode,readScore(2),1,
     funnelSettings(),bassProjection(.6,1),3);
   effects.funnel=true;
   frame();
 `);
 assert.equal(slices.length,0);
 assert.equal(render('chooseGeometry(true);frame()'),undefined);
 assert.equal(slices.length,16);
 assert.equal(render('effects.funnel=false;frame()'),undefined);
 assert.equal(slices.length,16);
 const beforeHits=sizes.length;
 render('effects.funnel=true;for(let i=0;i<14;i++)frame()');
 assert.equal(sizes.length,beforeHits);
 assert(render('frame().projector[0]')>0);
 assert.deepEqual(sizes.at(-1),[241,161]);
 render('frame(0)');
 assert.deepEqual(sizes.at(-1),[481,321]);
 assert.deepEqual(slices,Array.from({length:256},(_,i)=>i));
 console.log('Passed 3D cache handoff, reuse and resizing');
})().catch(err=>{console.error(err);process.exitCode=1});
