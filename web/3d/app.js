// Dropdown order matches the distance functions. The option values select
// their paired Rust grain methods independently of the GPU cache keys.
const chambers=[
 // radius, size, axial half-spacing, sector half-angle
 [2.02,.97,.86,Math.PI/8],
 [2.06,1.04,.98,Math.PI/8],
 [1.97,1.12,.84,Math.PI/8],
 [2.15,1.02,1.05,Math.PI/4],
 [2.14,1.12,1.,Math.PI/4],
 [2.07,1.06,.87,Math.PI/8],
 [1.98,1.08,.82,Math.PI/8],
 [1.93,1.13,.77,Math.PI/8]
];
const shortcutWidth=9;
const worldCount=chambers.length+1;
const mixMethod=14;
const smooth=x=>x*x*(3-2*x);
let aspect=1,exploreMix=0;
function resetJourney(){route=planRoute();exploreMix=0}
function worldChanged(){
 $('world').title=$('world').selectedOptions[0].textContent+' · Press 1–8 or 9 for Mix';
}
function measureCover(c){coverPixels(c)}
setEffect('funnel',true);

// Shuffle one bag at a time in song order. The seed belongs to the audio
// parameters too, so Mutate during a WAV export leaves that export intact.
let orderSeed,order=[];
function mixAt(t,key){
 if(orderSeed!==key){orderSeed=key;order=[]}
 // A slow clock carries sustained sounds. The pitch route pushes the
 // transition forward when the spectrum changes, independently of Explore.
 const phase=t/12+routePosition(t)/4;
 const n=Math.floor(phase);
 while(order.length<=n+2){
   const bag=chambers.map((_,i)=>i);
   let state=(key+1)^Math.imul(order.length+1,0x9e3779b9);
   for(let i=bag.length-1;i>0;i--){
     state^=state<<13;state^=state>>>17;state^=state<<5;
     const j=(state>>>0)%(i+1);
     [bag[i],bag[j]]=[bag[j],bag[i]];
   }
   if(bag[0]===order.at(-1))[bag[0],bag[1]]=[bag[1],bag[0]];
   order.push(...bag);
 }
 const amount=smooth(Math.max(0,Math.min(1,(phase-n-.26)/.50)));
 return {from:order[n],to:order[n+1],after:order[n+2],amount};
}

// Render the paired grain methods on the same sample clock as the
// geometry. The engine reuses its output, so save the first block before
// asking for the second. Interpolate per sample, including across seeks.
function block(frame,params){
 if(params[6]!==mixMethod)return dspBlock(frame,params);
 const [rate,,,,wet,key]=params;
 const {from,to,amount}=mixAt(frame/rate,key);
 const render=id=>dspBlock(frame,[...params.slice(0,6),+$('world').options[id].value]);
 if(amount===1)return render(to);
 const end=mixAt((frame+N)/rate,key);
 if(!wet||(!amount&&!end.amount))return render(from);
 const a=render(from).slice(),b=render(to);
 for(let i=0;i<N;i++){
   const k=amount+(end.amount-amount)*i/N;
   a[i]+=k*(b[i]-a[i]);
   a[i+N]+=k*(b[i+N]-a[i+N]);
 }
 return a;
}

function pass(program,names,samplers={}){
 const loc={program};
 gl.useProgram(program);
 for(const name of names.split(' '))loc[name]=gl.getUniformLocation(program,name);
 for(const [name,unit] of Object.entries(samplers))
   gl.uniform1i(gl.getUniformLocation(program,name),unit);
 return loc;
}
function target(buffer,w,h,shader){
 gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
 gl.viewport(0,0,w,h);
 gl.useProgram(shader.program);
}
function checkTarget(){
 if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
   throw Error('Incomplete 3D framebuffer');
}
function paint(){gl.drawArrays(gl.TRIANGLES,0,3)}

const side=224;
const cache=new Map();
let visible,incoming,crossing=0,bake,trace,resolve,layers,quad,bloom;
function init(){
 gl.disable(gl.DITHER);
 const field=compile(`/*VOLUME*/`);
 const tunnel=compile(`/*TUNNEL*/`);
 const reflect=compile(`/*RESOLVE*/`);
 bake=pass(field,'family slice side');
 gl.uniform1f(bake.side,side);
 trace=pass(tunnel,'viewLens res flight chamber nextChamber crossing motion pose printMap relief pressure grade',
   {volume:7,nextVolume:8,cover:0});
 resolve=pass(reflect,'res',{quarter:1});
 layers=gl.createFramebuffer();
 quad=frameTarget(gl.TEXTURE1,false);
 gl.activeTexture(gl.TEXTURE0);
 gl.bindTexture(gl.TEXTURE_2D,gl.createTexture());
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
   gl.texParameteri(gl.TEXTURE_2D,dir,gl.MIRRORED_REPEAT);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([0,0,0,255]));
 gl.generateMipmap(gl.TEXTURE_2D);
}

// Reuse the least recently requested allocation, protecting the volume
// still on screen. Interrupted bakes can resume until their slot is reused.
function requestVolume(id){
 let entry=cache.get(id);
 if(entry)cache.delete(id);
 else{
   let texture;
   if(cache.size===3){
     const old=Array.from(cache.values()).find(item=>item!==visible&&item!==incoming);
     cache.delete(old.id);
     texture=old.texture;
   }else{
     texture=gl.createTexture();
     gl.activeTexture(gl.TEXTURE7);
     gl.bindTexture(gl.TEXTURE_3D,texture);
     gl.texStorage3D(gl.TEXTURE_3D,1,gl.R8,side,side,side);
     for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])
       gl.texParameteri(gl.TEXTURE_3D,dir,gl.CLAMP_TO_EDGE);
     for(const filter of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])
       gl.texParameteri(gl.TEXTURE_3D,filter,gl.LINEAR);
   }
   entry={id,texture,next:0};
 }
 cache.set(id,entry);
 return entry;
}
function buildVolume(id){
 const entry=requestVolume(id);
 if(entry.next<side){
   target(layers,side,side,bake);
   gl.uniform1i(bake.family,id);
   const end=Math.min(side,entry.next+16);
   for(;entry.next<end;entry.next++){
     gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,entry.texture,0,entry.next);
     if(entry.next===0)checkTarget();
     gl.uniform1f(bake.slice,entry.next);
     paint();
   }
 }
 return entry;
}

function prepareVolumes(t){
 const selection=$('world').selectedIndex;
 const mix=selection===chambers.length?mixAt(t,seed):null;
 // A seek into a settled passage only needs the destination.
 const settled=mix?.amount===1;
 const first=buildVolume(settled?mix.to:mix?.from??selection);
 $('baking').hidden=first.next===side;
 if(first.next<side){
   $('baking').textContent='Building '+$('world').options[first.id].textContent+' · '+Math.round(100*first.next/side)+'%';
 }else{
   visible=first;
   incoming=null;
   crossing=0;
   if(settled)buildVolume(mix.after);
   else if(mix){
     // Prepare the destination during the solo passage. Once both
     // textures are ready the third slot can look one passage ahead.
     const next=buildVolume(mix.to);
     if(next.next===side){
       incoming=next;
       crossing=mix.amount;
       buildVolume(mix.after);
     }
   }
 }
 if(visible){
   gl.activeTexture(gl.TEXTURE7);
   gl.bindTexture(gl.TEXTURE_3D,visible.texture);
   gl.activeTexture(gl.TEXTURE8);
   gl.bindTexture(gl.TEXTURE_3D,(incoming??visible).texture);
 }
 gl.activeTexture(gl.TEXTURE0);
 return first.next===side&&(!mix||settled||!mix.amount||!!incoming);
}

const fraction=id=>value(id)/100;
// Interpolate orientations on the analysed pitch route. The angle stays
// continuous through a handoff, even on a seek across multiple chambers.
function orientation(t,s,key,range){
 let a=.22*Math.sin(.28*s[0]+key)+.16*s[5];
 let b=.26*Math.cos(.18*s[7]+key)+.14*s[13];
 if(range){
   const pos=routePosition(t),n=Math.floor(pos),f=smooth(pos-n);
   for(const i of [n,n+1]){
     const row=routeScore(i);
     const phase=key+2.4*i+3*row[18]-2*row[20];
     const amount=range*(i===n?1-f:f);
     a+=amount*1.35*Math.sin(phase+2*row[19]);
     b+=amount*1.28*Math.cos(.76*phase+row[6]);
   }
 }
 return [Math.cos(a),Math.sin(a),Math.cos(b),Math.sin(b)];
}
function scene(t,smoothing,speed,wobble){
 const intensity=effects.funnel?fraction('funnelIntensity'):0;
 const suction=intensity*fraction('funnelSuction');
 const s=visualScore(t,smoothing,speed,wobble,suction);
 const key=seed*.71;
 const wave=timeline?suction*wobble*(1-smoothing)**2:0;
 if(wave)readPressure(t);else pressure.fill(0);
 const bass=effects.bass?fraction('bassStrength')*s[21]*(2-s[21]):0;
 const angle=87+7*s[8]+(63-7*s[8])*bass;
 return {
   time:t,
   flight:[.37*s[7]+.11*s[0],.115*s[15]+.18*key,Math.tan(angle*Math.PI/360),intensity*fraction('twist')],
   motion:[intensity*fraction('funnelDepth')*s[22],wave,.015*(s[10]+s[11]),.82*s[12]],
   pose:orientation(t,s,key,smooth(exploreMix)*fraction('range')),
   printMap:[hasArt?aspect:1,.45+1.85*fraction('printSize'),fraction('rayPreserve'),+hasArt],
   power:effects.glow?s[16]*fraction('glowStrength')*3.4:0
 };
}

function prepareGlow(w,h){
 if(!bloom){
   const bright=compile(`/*BRIGHT*/`);
   const glow=compile(`/*GLOW*/`);
   bloom={extract:pass(bright,'ceiling',{picture:5}),compose:pass(glow,'ceiling power grade',{picture:5,light:6}),
     picture:frameTarget(gl.TEXTURE5,false),light:frameTarget(gl.TEXTURE6,true)};
 }
 if(w!==bloom.w||h!==bloom.h){
   bloom.picture.resize(w,h);
   checkTarget();
   bloom.light.resize(Math.ceil(w/2),Math.ceil(h/2));
   checkTarget();
   gl.activeTexture(gl.TEXTURE0);
   bloom.w=w;bloom.h=h;
 }
 return bloom.picture.buffer;
}
function glowWalls(w,h,power){
 const {extract,compose,light}=bloom;
 const ceiling=1-grade[1]*(1-grade[2]);
 target(light.buffer,Math.ceil(w/2),Math.ceil(h/2),extract);
 gl.uniform1f(extract.ceiling,ceiling);
 paint();
 target(quad.buffer,w,h,compose);
 gl.activeTexture(gl.TEXTURE6);
 gl.generateMipmap(gl.TEXTURE_2D);
 gl.activeTexture(gl.TEXTURE0);
 gl.uniform4fv(compose.grade,grade);
 gl.uniform1f(compose.ceiling,ceiling);
 gl.uniform1f(compose.power,power);
 paint();
}
function render(w,h,state){
 const x=Math.ceil(w/2),y=Math.ceil(h/2);
 if(x!==quad.w||y!==quad.h){
   quad.resize(x,y);
   checkTarget();
   gl.activeTexture(gl.TEXTURE0);
   quad.w=x;quad.h=y;
 }
 const glow=state.power>.001;
 target(glow?prepareGlow(x,y):quad.buffer,x,y,trace);
 sampleCover(state.time);
 gl.uniform4fv(trace.viewLens,lensSettings());
 gl.uniform2f(trace.res,w/2,h/2);
 gl.uniform4fv(trace.chamber,chambers[visible.id]);
 gl.uniform4fv(trace.nextChamber,chambers[(incoming??visible).id]);
 gl.uniform1f(trace.crossing,crossing);
 for(const name of ['flight','motion','pose','printMap'])gl.uniform4fv(trace[name],state[name]);
 gl.uniform4fv(trace.grade,grade);
 gl.uniform1f(trace.relief,fraction('relief'));
 gl.uniform1fv(trace.pressure,pressure);
 paint();
 if(glow)glowWalls(x,y,state.power);
 target(null,w,h,resolve);
 gl.uniform2f(resolve.res,w,h);
 paint();
}
function draw(ms){
 requestAnimationFrame(draw);
 if(movieJob)return;
 const t=frameCount?playhead()/ctx.sampleRate:ms/1000;
 if(frameCount){$('elapsed').textContent=clock(t);$('seek').value=t}
 if(!trace)return;
 try{
   const dt=lastDraw===undefined?1:Math.min(.1,(ms-lastDraw)/1000);
   lastDraw=ms;
   const ramp=(x,on,rate)=>Math.max(0,Math.min(1,x+(on?1:-1)*rate*dt));
   chillMix=ramp(chillMix,chill,2.5);
   wobbleMix=ramp(wobbleMix,!noWobble,3);
   exploreMix=ramp(exploreMix,effects.explore,1.7);
   prepareVolumes(t);
   if(!visible)return;
   const scale=Math.min(devicePixelRatio,Math.sqrt(1850000/(innerWidth*innerHeight)));
   const w=Math.max(1,Math.round(innerWidth*scale)),h=Math.max(1,Math.round(innerHeight*scale));
   renderAt(t,w,h);
 }catch(e){fail(e)}
}
function fail(e){
 trace=null;
 console.error(e);
 $('baking').hidden=false;
 $('baking').textContent='3D rendering needs WebGL 2. Audio controls are still available.';
}
try{init()}catch(e){fail(e)}
requestAnimationFrame(draw);

function movieRenderer(){
 if(!trace)throw Error('WebGL 2 is unavailable.');
 return {
   async frame(t,w,h){
     while(!prepareVolumes(t))await yieldMovie();
     renderAt(t,w,h);
   },
   restore(){}
 };
}
function renderAt(t,w,h){
   const blend=smooth(chillMix);
   const speed=fraction('flight')*(1-blend*(1-fraction('travel')));
   grade.set([tone,blend,fraction('brightness'),hasArt?inkThreshold:.35]);
   if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
   render(w,h,scene(t,blend*fraction('smoothing'),speed,smooth(wobbleMix)));
}
