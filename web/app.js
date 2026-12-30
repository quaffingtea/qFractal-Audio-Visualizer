const block=dspBlock;
function worldChanged(){updateRayMapping()}
const shortcutWidth=8;
const worldCount=14;
const levels=new Float32Array(18),slowLevels=new Float32Array(18),visualLevels=new Float32Array(18);
function resetJourney(){
 levels.fill(0);slowLevels.fill(0);
 route=planRoute();
 regions.fill(null);exploreMix=0;
}
function measureCover(c){
 landmarks=findLandmarks(c);
 loadSelection(c);
}
/*SPATIAL*/
/*EXPLORE*/
/*RAYMARCH*/
let program,uniform={},cover,structure,aspect=1;
let resolveProgram,quarter,target,resolveUniform={};
function init(){
 program=compile(`/*SHADER*/`);
 resolveProgram=compile(`/*RESOLVE*/`);
 for(const name of 'selection viewLens grade cover quarter res unfold aspect art projector framing mirrorFrame eyeOffset walls'.split(' '))
   resolveUniform[name]=gl.getUniformLocation(resolveProgram,name);
 gl.useProgram(resolveProgram);
 gl.uniform1i(resolveUniform.quarter,1);
 gl.uniform1i(gl.getUniformLocation(resolveProgram,'transport'),9);
 gl.uniform1i(gl.getUniformLocation(resolveProgram,'structure'),3);
 gl.disable(gl.DITHER);
 target=gl.createFramebuffer();
 quarter=gl.createTexture();
 gl.activeTexture(gl.TEXTURE1);
 gl.bindTexture(gl.TEXTURE_2D,quarter);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.NEAREST);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.NEAREST);
 gl.activeTexture(gl.TEXTURE0);
 gl.useProgram(program);
 for(const name of 'selection viewLens regions voyage chartA chartB explorePreserve clarity smoothing grade structure preserve cache focus unfold score motif lens bassLens funnel pressure projector framing mirrorFrame eyeOffset walls agitation micro timbre wake landmarks aspect res amount chaos seed art depth energy pan direction mode'.split(' '))
   uniform[name]=gl.getUniformLocation(program,name);
 gl.uniform1i(gl.getUniformLocation(program,'transport'),9);
 initSelection();
 initRegions();
 // WebAssembly owns the immutable array. Upload once before PCM reserves
 // can grow its memory. Keep the image, quadrant and fields on separate units.
 gl.activeTexture(gl.TEXTURE2);
 const fields=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D_ARRAY,fields);
 gl.texImage3D(gl.TEXTURE_2D_ARRAY,0,gl.R8,512,512,6,0,gl.RED,gl.UNSIGNED_BYTE,
   new Uint8Array(dsp.memory.buffer,dsp.fields_ptr(),6*512*512));
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
   gl.texParameteri(gl.TEXTURE_2D_ARRAY,dir,gl.MIRRORED_REPEAT);
 gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
 gl.uniform1i(uniform.cache,2);
 gl.activeTexture(gl.TEXTURE3);
 structure=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D,structure);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
   gl.texParameteri(gl.TEXTURE_2D,dir,gl.CLAMP_TO_EDGE);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.R8,64,64,0,gl.RED,gl.UNSIGNED_BYTE,null);
 gl.uniform1i(uniform.structure,3);
 gl.activeTexture(gl.TEXTURE0);
 cover=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,cover);
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,dir,gl.MIRRORED_REPEAT);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([9,7,23,255]));
 gl.generateMipmap(gl.TEXTURE_2D);
}
// Look for areas with contrast in several directions. Blur the response
// over a neighbourhood so related pixels move together, including the
// relatively smooth interior of a feature surrounded by edges.
function structureMap(rgba){
 const side=64, size=side*side;
 const density=new Float32Array(size);
 for(let y=1;y<side-1;y++)for(let x=1;x<side-1;x++){
   const k=y*side+x, i=k*4;
   let xx=0,yy=0;
   for(let c=i;c<i+3;c++){
     xx+=(rgba[c+4]-rgba[c-4])**2;
     yy+=(rgba[c+256]-rgba[c-256])**2;
   }
   density[k]=Math.sqrt(Math.sqrt(xx*yy)+.15*(xx+yy));
 }
 // Separable smoothing with a compact kernel. Normalise against the
 // picture's own contrast so muted or monochrome covers work too.
 const work=new Float32Array(size);
 for(let pass=0;pass<4;pass++){
   const src=pass%2?work:density, dest=pass%2?density:work;
   for(let y=0;y<side;y++)for(let x=0;x<side;x++){
     let sum=0;
     for(let j=-5;j<=5;j++){
       const i=pass%2?(y+j)*side+x:y*side+x+j;
       const pos=(pass%2?y:x)+j;
       if(pos>=0&&pos<side)sum+=src[i]*(6-Math.abs(j));
     }
     dest[y*side+x]=sum/36;
   }
 }
 const scale=Math.max(2,density.slice().sort()[Math.floor(size*.91)]);
 return Uint8Array.from(density,v=>Math.round(255*Math.min(1,v/scale)));
}

// Pick separated patches with strong colour or luminance edges. Coordinates
// are in the same bottom-up space as the uploaded WebGL texture.
function findLandmarks(image){
 const pixels=coverPixels(image);
 gl.activeTexture(gl.TEXTURE3);
 gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,64,64,gl.RED,gl.UNSIGNED_BYTE,structureMap(pixels));
 gl.activeTexture(gl.TEXTURE0);
 const candidates=[];
 for(let y=5;y<60;y+=3)for(let x=5;x<60;x+=3){
   let contrast=0;
   for(let j=-2;j<=2;j++)for(let i=-2;i<=2;i++){
     const k=4*((y+j)*64+x+i);
     for(let ch=k;ch<k+3;ch++)
       contrast+=Math.abs(pixels[ch]-pixels[ch+4])+Math.abs(pixels[ch]-pixels[ch+256]);
   }
   candidates.push({x:x/32-1,y:y/32-1,weight:1+Math.sqrt(contrast)});
 }
 const chosen=[];
 for(let i=0;i<6;i++){
   const best=candidates.reduce((a,b)=>a.weight>b.weight?a:b);
   chosen.push(best.x,best.y);
   for(const p of candidates){
     const d=Math.hypot(p.x-best.x,p.y-best.y);
     p.weight*=Math.min(1,d*d*2);
   }
 }
 return new Float32Array(chosen);
}
const fallback=new Float32Array([-.76,-.55,.14,.42,.27,.68,.77,-.50,.11,.08,-.42,-.22]);
const focusPoints=new Float32Array(dsp.memory.buffer,dsp.focus_ptr(),12).slice();
let landmarks=fallback;
// Short-axis pinhole camera. Ease the measured bass toward the slider
// limit so a hard kick can reach almost the full 150 degrees.
function bassProjection(bass,strength){
 const drive=bass*(2-bass)*strength;
 const halfAngle=(60+90*drive)*Math.PI/360;
 return [drive,Math.tan(halfAngle)];
}
function funnelSettings(){
 const intensity=effects.funnel?value('funnelIntensity')/100:0;
 return [intensity*value('funnelDepth')/100,intensity*value('funnelSuction')/100,
         value('funnelIrregularity')/100,value('funnelRelief')/100];
}
// Sample the analysed track, never the render loop. The two distances
// accumulate independently, so a burst can travel through a slow zoom.
const wake=new Float32Array(32);
const wakeStep=.04;
function readWake(t,strength=1){
 if(!timeline||!strength)return wake.fill(0);
 let zoom=0,turn=0;
 for(let j=0;j<=16;j++){
   const index=Math.max(0,Math.min((t-wakeStep*j)*steps,timeline.length/stride-1));
   const a=Math.floor(index)*stride,b=Math.min(a+stride,timeline.length-stride);
   const z=timeline[a+7]+(timeline[b+7]-timeline[a+7])*(index%1);
   const w=timeline[a+15]+(timeline[b+15]-timeline[a+15])*(index%1);
   if(j){
     // Peak rates follow the zoom limit and the three weights in score.rs.
     wake[2*j-2]=strength*(zoom-z)/(wakeStep*7);
     wake[2*j-1]=strength*(turn-w)/(wakeStep*2.75);
   }
   zoom=z;turn=w;
 }
 return wake;
}

let quarterWidth=0,quarterHeight=0;
function beginFold(w,h){
 const width=Math.ceil(w/2),height=Math.ceil(h/2);
 gl.bindFramebuffer(gl.FRAMEBUFFER,target);
 if(width!==quarterWidth||height!==quarterHeight){
   gl.activeTexture(gl.TEXTURE1);
   gl.bindTexture(gl.TEXTURE_2D,quarter);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,width,height,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,quarter,0);
   gl.activeTexture(gl.TEXTURE0);
   quarterWidth=width;quarterHeight=height;
 }
 gl.viewport(0,0,width,height);
}
function showFold(w,h,unfold,destination,projection,selection){
 gl.bindFramebuffer(gl.FRAMEBUFFER,destination);
 gl.viewport(0,0,w,h);
 gl.useProgram(resolveProgram);
 setProjector(resolveUniform,projection);
 gl.uniform3fv(resolveUniform.selection,selection);
 gl.uniform4fv(resolveUniform.grade,grade);
 gl.uniform1f(resolveUniform.unfold,unfold);
 gl.uniform1f(resolveUniform.aspect,aspect);
 gl.uniform1f(resolveUniform.art,+hasArt);
 gl.uniform2f(resolveUniform.res,w,h);
 gl.drawArrays(gl.TRIANGLES,0,3);
}

// The colour controls share the finished scene, after unfolding and
// palette selection. Skip this pass entirely with all effects at zero.
let bloom;
function prepareGlow(w,h){
 if(!bloom){
   const bright=compile(`/*BRIGHT*/`);
   const glow=compile(`/*GLOW*/`);
   for(const pass of [bright,glow]){
     gl.useProgram(pass);
     gl.uniform1i(gl.getUniformLocation(pass,'picture'),5);
   }
   gl.uniform1i(gl.getUniformLocation(glow,'light'),6);
   bloom={bright,glow,picture:frameTarget(gl.TEXTURE5,false),light:frameTarget(gl.TEXTURE6,true),
     extractLimit:gl.getUniformLocation(bright,'ceiling'),outputLimit:gl.getUniformLocation(glow,'ceiling'),
     power:gl.getUniformLocation(glow,'power'),clarity:gl.getUniformLocation(glow,'clarity'),
     cohesion:gl.getUniformLocation(glow,'cohesion'),grade:gl.getUniformLocation(glow,'grade')};
 }
 if(w!==bloom.w||h!==bloom.h){
   bloom.w=w;bloom.h=h;
   bloom.picture.resize(w,h);
   bloom.light.resize(Math.ceil(w/2),Math.ceil(h/2));
   gl.activeTexture(gl.TEXTURE0);
 }
 return bloom.picture.buffer;
}
function drawGlow(w,h,power,clarity,cohesion){
 const ceiling=1-grade[1]*(1-grade[2]);
 gl.bindFramebuffer(gl.FRAMEBUFFER,null);
 if(cohesion>0||bloom.filtered){
   gl.activeTexture(gl.TEXTURE5);
   if(bloom.filtered!==(cohesion>0)){
     bloom.filtered=cohesion>0;
     gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,bloom.filtered?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
   }
   if(bloom.filtered)gl.generateMipmap(gl.TEXTURE_2D);
   gl.activeTexture(gl.TEXTURE0);
 }
 if(power>0){
   gl.useProgram(bloom.bright);
   gl.uniform1f(bloom.extractLimit,ceiling);
   gl.bindFramebuffer(gl.FRAMEBUFFER,bloom.light.buffer);
   gl.viewport(0,0,Math.ceil(w/2),Math.ceil(h/2));
   gl.drawArrays(gl.TRIANGLES,0,3);
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   gl.activeTexture(gl.TEXTURE6);
   gl.generateMipmap(gl.TEXTURE_2D);
   gl.activeTexture(gl.TEXTURE0);
 }
 gl.useProgram(bloom.glow);
 gl.uniform4fv(bloom.grade,grade);
 gl.uniform1f(bloom.outputLimit,ceiling);
 gl.uniform1f(bloom.power,power);
 gl.uniform1f(bloom.clarity,clarity);
 gl.uniform1f(bloom.cohesion,cohesion);
 gl.viewport(0,0,w,h);
 gl.drawArrays(gl.TRIANGLES,0,3);
}

function draw(ms){
 requestAnimationFrame(draw);
 if(movieJob)return;
 const t=frameCount?playhead()/ctx.sampleRate:ms/1000;
 if(frameCount){
   $('elapsed').textContent=clock(t);$('seek').value=t;
 }
 if(!program)return;
 const dt=lastDraw===undefined?1:Math.min(.1,(ms-lastDraw)/1000);
 lastDraw=ms;
 const scale=Math.min(devicePixelRatio,Math.sqrt(1850000/(innerWidth*innerHeight)));
 const w=Math.max(1,Math.round(innerWidth*scale)),h=Math.max(1,Math.round(innerHeight*scale));
 renderAt(t,w,h,dt,playing?queue.find(x=>x.end>ctx.currentTime):null);
}

// Keep the live grain followers independent of the offline render.
function movieRenderer(params){
 if(!program)throw Error('WebGL 2 is unavailable.');
 const saved=[levels.slice(),slowLevels.slice()];
 levels.fill(0);slowLevels.fill(0);
 let lastBlock=-1,item;
 return {
   async frame(t,w,h,dt){
     if(effects.explore){
       const base=Math.floor(routePosition(t));
       ensureRegions(base,params[6],params[5]);
       await Promise.all([regions[base%3].loaded,regions[(base+1)%3].loaded]);
     }
     if(raymarch&&effects.funnel&&value('funnelIntensity')){
       volumeCache??=initVolume();
       while(!bakeVolume(volumeCache))await yieldMovie();
       gl.activeTexture(gl.TEXTURE0);
     }
     const start=Math.floor(t*params[0]/N)*N;
     if(start!==lastBlock){
       item={params,levels:block(start,params).slice(2*N)};
       lastBlock=start;
     }
     renderAt(t,w,h,dt,item);
   },
   restore(){levels.set(saved[0]);slowLevels.set(saved[1])}
 };
}
function renderAt(t,w,h,dt,item){
 const ramp=x=>{x=Math.max(0,Math.min(x,1));return x*x*(3-2*x)};
 chillMix=Math.max(0,Math.min(1,chillMix+(chill?1:-1)*dt*2.5));
 wobbleMix=Math.max(0,Math.min(1,wobbleMix+(noWobble?-1:1)*dt*3));
 const blend=ramp(chillMix),wobble=ramp(wobbleMix);
 const smoothing=blend*value('smoothing')/100;
 const speed=1-blend*(1-value('travel')/100);
 grade.set([tone,blend,value('brightness')/100,hasArt?inkThreshold:.35]);
 if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;gl.viewport(0,0,w,h)}
 const current=item?.params;
 if(item)for(let i=0;i<18;i++){
     const target=i<6?Math.min(1,item.levels[i]*8):item.levels[i];
     levels[i]+=(1-(i<6?.7:.88)**(60*dt))*(target-levels[i]);
     slowLevels[i]+=(1-Math.exp(-dt/.42))*(target-slowLevels[i]);
 }
 // Grain energy, pan and reversals can jerk a fold even with no ripples.
 // Keep tracking them so restoring wobble doesn't replay stale values.
 for(let i=0;i<18;i++)
   visualLevels[i]=wobble*(levels[i]*(1-smoothing)**2+slowLevels[i]*smoothing*(2-smoothing));
 const mode=current?.[6]??value('world');
 // Leave most of even a short sample for the folded image.
 const opening=frameCount?ramp(t/Math.min(3.5,0.12*frameCount/ctx.sampleRate)):1;
 const unfold=ramp(value('visual')/55)*opening;
 const [depth,suction,irregularity,relief]=funnelSettings();
 const score=visualScore(t,smoothing,speed,wobble,suction);
 const power=effects.glow?score[16]*value('glowStrength')*.034:0;
 const clarity=value('clarity')/100*opening*ramp(value('visual')/17);
 const cohesion=value('cohesion')/100;
 const destination=power>.001||clarity>0||cohesion>0?prepareGlow(w,h):null;
 const strength=effects.bass?unfold*value('bassStrength')/100:0;
 const bass=bassProjection(score[21],strength);
 const wave=timeline?suction*unfold*(1-smoothing)**2:0;
 const funnel=[depth*unfold*score[22],wave,irregularity,relief];
 if(wave>0)readPressure(t);
 sampleCover(t);
 const selection=selectionAt(t,mode>=3?unfold:opening*ramp(value('visual')/17),smoothing,wobble);
 const projection=traceWalls(w,h,mode,score,unfold,funnel,bass,current?.[5]??seed);
 gl.useProgram(program);
 setProjector(uniform,projection);
 gl.uniform3fv(uniform.selection,selection);
 gl.uniform1f(uniform.clarity,clarity);
 if(mode>=3)beginFold(w,h);
 else gl.bindFramebuffer(gl.FRAMEBUFFER,destination);
 gl.uniform1f(uniform.smoothing,smoothing);
 exploreFrame(t,mode,current?.[5]??seed,dt);
 gl.uniform1f(uniform.explorePreserve,value('explorePreserve')/100);
 gl.uniform4fv(uniform.grade,grade);
 gl.uniform4fv(uniform.score,score.slice(0,4));
 gl.uniform4fv(uniform.motif,score.slice(4,8));
 gl.uniform1f(uniform.lens,score[8]);
 gl.uniform2fv(uniform.bassLens,bass);
 gl.uniform4fv(uniform.funnel,funnel);
 if(wave>0)gl.uniform1fv(uniform.pressure,pressure);
 gl.uniform1f(uniform.agitation,score[9]);
 gl.uniform3fv(uniform.micro,score.slice(10,13));
 gl.uniform3fv(uniform.timbre,score.slice(13,16));
 if(mode>=3 && value('preserve')>0)
   gl.uniform2fv(uniform.wake,readWake(t,wobble*(1-smoothing)**2));
 gl.uniform2fv(uniform.landmarks,hasArt?landmarks:fallback);
 gl.uniform2f(uniform.res,mode>=3?w/2:w,mode>=3?h/2:h);
 gl.uniform1i(uniform.mode,mode);
 if(mode>=8)gl.uniform2fv(uniform.focus,focusPoints.subarray(2*(mode-8),2*(mode-7)));
 gl.uniform1fv(uniform.energy,visualLevels.subarray(0,6));
 gl.uniform1fv(uniform.pan,visualLevels.subarray(6,12));
 gl.uniform1fv(uniform.direction,visualLevels.subarray(12));
 const state={unfold,preserve:value('preserve')/100,aspect:hasArt?aspect:1,seed:current?.[5]??seed,art:+hasArt,amount:value('visual')/100,
   chaos:current?.[3]??value('chaos')/100,depth:current?.[2]??value('layers')};
 for(const [key,v] of Object.entries(state))gl.uniform1f(uniform[key],v);
 gl.drawArrays(gl.TRIANGLES,0,3);
 if(mode>=3)showFold(w,h,unfold,destination,projection,selection);
 if(destination)drawGlow(w,h,power,clarity,cohesion);
}
try{init()}catch(e){program=null;console.error(e);say('Visuals need WebGL 2. Audio controls are still available.',0)}
requestAnimationFrame(draw);
