// A trilinear lookup interpolates both in cover space and between the
// precomputed quietness levels. Unit 9 stays independent of raymarching.
let selectionMap=null;
function initSelection(){
 gl.activeTexture(gl.TEXTURE9);
 gl.bindTexture(gl.TEXTURE_3D,gl.createTexture());
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T,gl.TEXTURE_WRAP_R])
   gl.texParameteri(gl.TEXTURE_3D,dir,gl.CLAMP_TO_EDGE);
 gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
 gl.texParameteri(gl.TEXTURE_3D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
 gl.texImage3D(gl.TEXTURE_3D,0,gl.RG16F,1,1,1,0,gl.RG,gl.FLOAT,null);
 gl.activeTexture(gl.TEXTURE0);
}
function analyseCover(pixels,w,h){
 const shape=dsp.cover_grid(w,h);
 const nx=shape&255,ny=(shape>>8)&255,layers=shape>>16;
 const input=dsp.cover_buffer(w,h);
 new Uint8Array(dsp.memory.buffer,input,pixels.length).set(pixels);
 const ptr=dsp.analyse_cover(w,h);
 // Subsequent audio allocations can grow WASM memory and detach its views.
 const offsets=new Float32Array(dsp.memory.buffer,ptr,2*(nx+1)*(ny+1)*layers).slice();
 const frequency=new Float32Array(dsp.memory.buffer,dsp.cover_frequency(),nx*ny).slice();
 gl.activeTexture(gl.TEXTURE9);
 gl.texImage3D(gl.TEXTURE_3D,0,gl.RG16F,nx+1,ny+1,layers,0,gl.RG,gl.FLOAT,offsets);
 gl.activeTexture(gl.TEXTURE0);
 selectionMap={nx,ny,layers,offsets,frequency};
}
function loadSelection(c){
 const pixels=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
 analyseCover(pixels,c.width,c.height);
 // Keep a small, upright reference for the optional inspector only.
 const ref=document.createElement('canvas'),s=260/Math.max(c.width,c.height);
 ref.width=Math.max(1,Math.round(c.width*s));
 ref.height=Math.max(1,Math.round(c.height*s));
 const pen=ref.getContext('2d');
 pen.translate(0,ref.height);pen.scale(1,-1);
 pen.drawImage(c,0,0,ref.width,ref.height);
 const heat=pen.getImageData(0,0,ref.width,ref.height);
 const {nx,ny,frequency}=selectionMap;
 for(let y=0;y<ref.height;y++)for(let x=0;x<ref.width;x++){
   const k=(y*ref.width+x)*4;
   const f=frequency[(ny-1-Math.floor(y*ny/ref.height))*nx+Math.floor(x*nx/ref.width)];
   const light=.25+.55*(heat.data[k]+heat.data[k+1]+heat.data[k+2])/765;
   heat.data[k]=(38+217*f)*light;
   heat.data[k+1]=(222-114*f)*light;
   heat.data[k+2]=(228-174*f)*light;
   heat.data[k+3]=255;
 }
 pen.putImageData(heat,0,0);
 selectionMap.ref=ref;
}
function inspectSelection(strength,stage){
 if(openPanel!=='view'||!$('frequencyMap').open||movieJob)return;
 const map=selectionMap,canvas=$('frequencyCanvas');
 const available=hasArt&&map?.ref;
 canvas.hidden=!available;
 if(!available){
   $('frequencyHint').textContent='Load artwork to see its spatial frequencies.';
   return;
 }
 // Plot a grid through the same coordinate map as the final pigment. Its
 // distribution is independent of which fractal happens to be on screen.
 const key=Math.round(stage*64)+':'+Math.round(strength*100);
 if(map.last===key)return;
 map.last=key;
 $('frequencyHint').textContent='Teal marks broad areas, orange marks fine textures. White dots show how a regular sample grid moves with the music.';
 const {nx,ny,ref,offsets,layers}=map;
 canvas.width=ref.width;canvas.height=ref.height;
 const pen=canvas.getContext('2d');
 pen.drawImage(ref,0,0);
 pen.fillStyle='#fffe';
 const a=Math.floor(stage),f=stage-a;
 const stride=2*(nx+1)*(ny+1);
 const delta=k=>strength*((1-f)*offsets[a*stride+k]+f*offsets[Math.min(layers-1,a+1)*stride+k]);
 for(let y=2;y<ny;y+=5)for(let x=2;x<nx;x+=5){
   const k=2*(y*(nx+1)+x);
   const u=x/nx+delta(k),v=y/ny+delta(k+1);
   pen.fillRect(u*canvas.width-1,(1-v)*canvas.height-1,2,2);
 }
}
function selectionAt(t,opening,smoothing,wobble){
 let quiet=quietness(t);
 // The same song time always gives the same displacement, including in
 // offline renders. Ease the movement further in Chill and No wobble.
 const ease=Math.max(smoothing,1-wobble);
 if(ease&&hasArt&&detailCurve){
   let total=0;
   for(let i=-4;i<=4;i++)total+=(5-Math.abs(i))*quietness(Math.max(0,t+i*.075));
   quiet+=ease*(total/25-quiet);
 }
 const layers=selectionMap?.layers??1;
 const stage=Math.max(0,Math.min(1,quiet))*value('frequencyRange')/100*(layers-1);
 const strength=hasArt&&stage>0?value('spatial')/100*opening:0;
 inspectSelection(strength,stage);
 return [strength,strength*value('recursiveInfluence')/100,(stage+.5)/layers];
}
