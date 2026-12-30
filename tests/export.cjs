// Run both packaged players against a recording WebGL context. The Rust
// integration test covers the other side of the same frame protocol.
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');

async function exercise(volume){
 const page=fs.readFileSync(volume?'Audio Fractal 3D.html':'Audio Fractal.html','utf8');
 const script=page.split('<script>')[1].split('</script>')[0];
 const elements={};
 for(const [,id,attrs] of page.matchAll(/ id="(\w+)"([^>]*)>/g))
   elements[id]={replaceChildren(){},append(){},value:attrs.match(/value="(\d+)"/)?.[1],getContext:()=>gl,
     setAttribute(){},click(){return this.onclick()},dataset:{},close(){this.open=false},showModal(){this.open=true}};
 const options=[...page.matchAll(/<option value="(\d+)" data-hint="([^"]+)">([^<]+)<\/option>/g)]
   .map(([,value,hint,textContent])=>({value,dataset:{hint},textContent}));
 elements.world={options,selectedIndex:volume?8:1,get value(){return options[this.selectedIndex].value},
   get selectedOptions(){return [options[this.selectedIndex]]}};
 const width=320,height=180;
 elements.movieSize.value=width+'x'+height;
 elements.moviePreset.value='6';elements.movieRate.value='24';elements.movieAudio.value=volume?'1':'0';
 let downloaded=false,aborting=false;
 elements.movieDownload.submit=()=>{downloaded=true};
 const frames=[],calls=[];
 const gl=new Proxy({
   drawingBufferWidth:width,drawingBufferHeight:height,isContextLost:()=>false,NO_ERROR:0,getError:()=>0,
   createProgram:()=>({}),getShaderParameter:()=>true,getProgramParameter:()=>true,
   checkFramebufferStatus:()=>1,FRAMEBUFFER_COMPLETE:1,getUniformLocation:(_,name)=>name,
   readPixels(x,y,w,h){assert.equal(w,width);assert.equal(h,height)}
 },{get:(target,key)=>target[key]??(()=>{})});
 const context=vm.createContext({
   window:{},atob,crypto,AbortController,requestAnimationFrame(){},setInterval(){},clearTimeout(){},
   setTimeout(fn,ms){if(!ms)fn()},console,Blob,TextDecoder,
   document:{createElement:()=>({}),documentElement:{dataset:{decoder:'ffmpeg'}},getElementById:id=>elements[id],querySelectorAll:()=>[]},
   async fetch(path,{headers,body}){
     if(path==='/presets')return {ok:true,text:async()=>'[]'};
     if(path==='/region')return {ok:false};
     calls.push(path);
     if(path==='/video/start'){
       assert.equal(headers['X-Video'],[width,height,24,6,+volume,12].join(','));
       assert.equal(body.byteLength,volume?44+22050*4:4);
     }
     if(path==='/video/frame'){
       assert.equal(body.byteLength,width*height*4);
       frames.push(Number(headers['X-Frame']));
       if(aborting)elements.movieCancel.click();
     }
     return {ok:true,text:async()=>''};
   }
 });
 const run=code=>vm.runInContext(code,context);
 run(script);
 run(`
   ctx={sampleRate:44100,currentTime:0};frameCount=22050;cursor=1973;
   sourceAudio=new Uint8Array(4);
   const p=dsp.reserve(frameCount);
   const samples=new Float32Array(dsp.memory.buffer,p,2*frameCount);
   for(let i=0;i<frameCount;i++)samples[i]=samples[i+frameCount]=.2*Math.sin(.012*i);
   steps=ctx.sampleRate/dsp.score_hop();
   const ptr=dsp.analyse(ctx.sampleRate);
   timeline=new Float32Array(dsp.memory.buffer,ptr,stride*Math.ceil(frameCount/dsp.score_hop())).slice();
   resetJourney();effects.explore=effects.funnel=true;
   hasArt=true;coverSide=1024;
   detailCurve=planDetail();
   pickPoint(240,60,320,180);
   $('zoom').value=250;$('zoom').oninput();
   $('flatten').value=75;
 `);
 const [x,y,z,flat]=run('lensSettings()');
 assert(Math.abs(x+z*80/90-80/90)<1e-6);
 assert(Math.abs(y+z/3-1/3)<1e-6);
 assert.equal(flat,.75);
 if(!volume)run('chooseGeometry(true)');
 const previous=run('detailCurve');
 run(`
   const oldTimeline=timeline;
   timeline=new Float32Array(stride*500);
   for(let i=80;i<300;i++)for(const j of [2,3,9,16])timeline[stride*i+j]=1;
   detailCurve=planDetail();timeline=oldTimeline;
 `);
 if(!volume){
   // Exercise the real packaged WASM and coordinate maps independently
   // of the optional mip bias, including after a seek or a control change.
   run(`
     const rgba=new Uint8Array(128*64*4);
     for(let i=0;i<128*64;i++)rgba[4*i]=i%128<64?90:(i%2)*180;
     analyseCover(rgba,128,64);
   `);
   assert.equal(run('detailLod(0)'),0);
   assert(run('selectionMap.offsets.some(x=>Math.abs(x)>.1)'));
   assert(run('selectionMap.frequency[12]<selectionMap.frequency[100]'));
   const quiet=run('selectionAt(0,1,0,1)');
   assert(quiet[0]>.7&&quiet[1]>.3&&quiet[2]>.7);
   assert.equal(run('selectionAt(150/steps,1,0,1)[0]'),0);
   assert.deepEqual(run('selectionAt(0,1,0,1)'),quiet);
   assert.equal(run('selectionAt(0,0,0,1)[0]'),0);
   elements.recursiveInfluence.value=0;
   assert.equal(run('selectionAt(0,1,0,1)[1]'),0);
   assert.equal(run('selectionAt(0,1,0,1)[0]'),quiet[0]);
   elements.recursiveInfluence.value=55;
   elements.frequencyRange.value=0;
   assert.equal(run('selectionAt(0,1,0,1)[0]'),0);
   elements.frequencyRange.value=85;
   elements.spatial.value=0;
   assert.equal(run('selectionAt(0,1,0,1)[0]'),0);
   elements.spatial.value=80;
   elements.detail.value='65';
 }
 assert(run('detailLod(0)>3 && detailLod(150/steps)===0 && detailLod(305/steps)<detailLod(490/steps)'));
 context.previous=previous;run('detailCurve=previous');
 for(aborting of [true,false]){
   frames.length=calls.length=0;
   elements.video.click();
   await elements.movieStart.click();
   assert.equal(run('exporting'),false);
   assert.equal(run('cursor'),1973);
   assert.equal(downloaded,!aborting);
   assert.equal(calls.at(-1),aborting?'/video/cancel':'/video/finish');
   if(!aborting)assert.deepEqual(frames,Array.from({length:12},(_,i)=>i));
 }
 console.log('Passed focus, detail, offline frames, cancellation and playback restoration in '+(volume?'3D':'2D'));
}
exercise(false).then(()=>exercise(true)).catch(e=>{console.error(e);process.exitCode=1});
