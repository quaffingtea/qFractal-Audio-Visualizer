// The 3D option belongs to Funnel. Switching the effect off keeps the
// chosen geometry and the cache, so it can be brought back with U.
let raymarch=false,volumeCache,mirrorCover=true;
function updateRayMapping(){
 $('rayMapping').hidden=!raymarch||value('world')<3;
 $('rayMirror').setAttribute('aria-pressed',String(mirrorCover));
 $('raySingle').setAttribute('aria-pressed',String(!mirrorCover));
}
$('rayMirror').onclick=()=>{mirrorCover=true;updateRayMapping()};
$('raySingle').onclick=()=>{mirrorCover=false;updateRayMapping()};
function chooseGeometry(on){
 raymarch=on;
 updateRayMapping();
 $('projection').setAttribute('aria-pressed',String(!on));
 $('raymarch').setAttribute('aria-pressed',String(on));
 $('raySettings').hidden=$('rayHint').hidden=!on;
 $('projectionHint').hidden=on;
 $('rayStatus').hidden=true;
}
$('projection').onclick=()=>chooseGeometry(false);
$('raymarch').onclick=()=>chooseGeometry(true);

function initVolume(){
 const bake=compile(`/*VOLUME*/`);
 const trace=compile(`/*TUNNEL*/`);
 const loc={};
 for(const name of ['viewLens','mode','res','tunnel','funnel','pressure'])
   loc[name]=gl.getUniformLocation(trace,name);
 gl.useProgram(trace);
 gl.uniform1i(gl.getUniformLocation(trace,'volume'),7);
 const texture=gl.createTexture();
 gl.activeTexture(gl.TEXTURE7);
 gl.bindTexture(gl.TEXTURE_3D,texture);
 gl.texStorage3D(gl.TEXTURE_3D,1,gl.RG8,256,256,256);
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])
   gl.texParameteri(gl.TEXTURE_3D,dir,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 return {texture,bake,trace,loc,slice:gl.getUniformLocation(bake,'slice'),next:0,
   buffer:gl.createFramebuffer(),hits:frameTarget(gl.TEXTURE8,false)};
}
function checkTarget(){
 if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE)
   throw Error('Incomplete 3D render target');
}
// Work in batches while the ordinary projection continues playing.
// Never trace against a half-filled texture, even after a toggle.
function bakeVolume(cache){
 if(cache.next===256)return true;
 gl.bindFramebuffer(gl.FRAMEBUFFER,cache.buffer);
 gl.viewport(0,0,256,256);
 gl.useProgram(cache.bake);
 const end=cache.next+16;
 for(;cache.next<end;cache.next++){
   gl.framebufferTextureLayer(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,cache.texture,0,cache.next);
   if(cache.next===0)checkTarget();
   gl.uniform1f(cache.slice,cache.next);
   gl.drawArrays(gl.TRIANGLES,0,3);
 }
 $('rayStatus').hidden=cache.next===256;
 if(cache.next<256){
   $('rayStatus').textContent='Preparing walls · '+Math.round(cache.next*100/256)+'%';
   return false;
 }
 gl.deleteFramebuffer(cache.buffer);
 gl.deleteProgram(cache.bake);
 return true;
}

// Fix a projection centre in each 1.3-unit section of the tunnel. Keep
// it stationary while the camera crosses it, then ease to the next one.
// Both the pose and its framing depend on distance, never frame timing.
function wallProjection(travel,key,mirrored){
 const cell=travel/1.3;
 const index=Math.floor(cell);
 const x=Math.max(0,Math.min(1,(cell-index-.15)/.70));
 const anchor=1.3*(index+x*x*(3-2*x));
 const phase=.53*anchor+key;
 const angle=.18*Math.sin(.74*phase);
 const size=.41+.064*Math.sin(1.27*phase);
 const step=.24*phase,k=Math.floor(step),f=step-k;
 const ease=f*f*(3-2*f);
 const centre=i=>.5+.09*((1-ease)*landmarks[2*(k%6)+i]+ease*landmarks[2*((k+1)%6)+i]);
 // Let the focus travel between the axes and the outer walls. Anchor
 // its rotation and size to the same section as the projected image.
 const spin=.85*Math.sin(.82*phase)+.44*Math.cos(1.37*phase);
 const scale=1.58+.35*Math.sin(.93*phase);
 return {
   // Camera origin in the projector's frame. Subtract on the CPU to
   // preserve sub-pixel accuracy even after a long dive.
   eyeOffset:[0,0,travel-anchor],
   mirrorFrame:mirrored?[.39+.24*Math.cos(.91*phase),.38+.25*Math.sin(1.14*phase),
     scale*Math.cos(spin),scale*Math.sin(spin)]:[0,0,0,0],
   framing:[centre(0),centre(1),size*Math.cos(angle),size*Math.sin(angle)]
 };
}
function rayCamera(score,mix,funnel,bass,key,mode){
 const phase=.13*score[0]+.16*score[15]+.071*score[7]+key;
 const rough=funnel[2];
 const family=Math.min(1,1.8*rough)*(.5+.5*Math.sin(phase+2.6*score[5]+2*score[14]))**2;
 const slope=1.05+bass[0]*(bass[1]-Math.tan(Math.PI/6));
 const travel=.45*score[7]+.04*score[0];
 return {
   tunnel:[travel,.1*score[15]+.17*key,family,slope],
   projector:[mix,value('rayPreserve')/100,slope,1-(1-funnel[3])**4],
   ...wallProjection(travel,key,mirrorCover&&mode>=3)
 };
}

function traceWalls(w,h,mode,score,unfold,funnel,bass,key){
 if(!raymarch||!effects.funnel||!value('funnelIntensity'))return;
 try{
   volumeCache??=initVolume();
   const cache=volumeCache;
   if(!bakeVolume(cache)||!unfold)return;
   const mix=unfold*value('funnelIntensity')/100;
   const camera=rayCamera(score,mix,funnel,bass,key,mode);
   const rw=mode>=3?w/2:w,rh=mode>=3?h/2:h;
   const width=Math.ceil(rw),height=Math.ceil(rh);
   if(width!==cache.width||height!==cache.height){
     cache.hits.resize(width,height);
     checkTarget();
     cache.width=width;cache.height=height;
   }
   gl.useProgram(cache.trace);
   gl.bindFramebuffer(gl.FRAMEBUFFER,cache.hits.buffer);
   gl.viewport(0,0,width,height);
   gl.uniform4fv(cache.loc.viewLens,lensSettings());
   gl.uniform1i(cache.loc.mode,mode);
   gl.uniform2f(cache.loc.res,rw,rh);
   gl.uniform4fv(cache.loc.tunnel,camera.tunnel);
   gl.uniform4fv(cache.loc.funnel,funnel);
   if(funnel[1]>0)gl.uniform1fv(cache.loc.pressure,pressure);
   gl.drawArrays(gl.TRIANGLES,0,3);
   return camera;
 }catch(error){
   if(movieJob)throw error;
   console.error(error);
   chooseGeometry(false);
   say('3D unavailable on this device. Using Projection.',5000);
 }finally{
   gl.activeTexture(gl.TEXTURE0);
   gl.bindFramebuffer(gl.FRAMEBUFFER,null);
   gl.viewport(0,0,w,h);
 }
}
function setProjector(loc,camera){
 gl.uniform4fv(loc.viewLens,lensSettings());
 gl.uniform4fv(loc.projector,camera?.projector??[0,0,0,0]);
 if(camera){
   gl.uniform4fv(loc.framing,camera.framing);
   gl.uniform4fv(loc.mirrorFrame,camera.mirrorFrame);
   gl.uniform3fv(loc.eyeOffset,camera.eyeOffset);
 }
 gl.uniform1i(loc.walls,camera?8:0);
}
