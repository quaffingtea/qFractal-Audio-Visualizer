// Three rolling windows. The third is prepared while the first two
// interact. Each window is addressed by song distance, never wall time.
let exploreMix=0,regionTexture;
const regions=new Array(3);
function initRegions(){
 gl.activeTexture(gl.TEXTURE4);
 regionTexture=gl.createTexture();
 gl.bindTexture(gl.TEXTURE_2D_ARRAY,regionTexture);
 gl.texStorage3D(gl.TEXTURE_2D_ARRAY,9,gl.R8,256,256,3);
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
   gl.texParameteri(gl.TEXTURE_2D_ARRAY,dir,gl.MIRRORED_REPEAT);
 gl.texParameteri(gl.TEXTURE_2D_ARRAY,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
 gl.uniform1i(uniform.regions,4);
 gl.activeTexture(gl.TEXTURE0);
}
// Select from the whole field. A musical fingerprint sets the target
// gradient direction, alignment and edge density. Contrast saturates
// early so sparse tendrils and broad ridges can beat busy boundaries.
function locate(n,mode,key,s=routeScore(n===0 ? .19 : n)){
 const fract=x=>x-Math.floor(x);
 const a=n*.618034+key*.1031+mode*.094+3*s[4]-2*s[6]+s[13]+1.7*s[18];
 const b=n*.414214+key*.0817+2*s[5]+s[14]+s[8]+1.7*s[19];
 const id=mode>=8?mode-8:Math.floor(6*fract(a-.73*b+1.3*s[20]));
 const level=Math.floor(6*fract(b-.17*a+s[9]+s[20]));
 const span=regionSpan(id,level);
 const bank=new Uint8Array(dsp.memory.buffer,dsp.fields_ptr()+id*512*512,512*512);
 const heading=6.283*(s[18]+s[6]+.5*s[13]+key*.133);
 const tx=Math.cos(heading),ty=Math.sin(heading);
 const alignment=.5+.48*Math.sin(10*s[19]+6*s[14]+2*s[9]+key);
 const density=.53+.38*Math.sin(9*s[20]+4*s[5]+6*s[13]+.73*key);
 const heights=new Float32Array(49);
 let best=-Infinity,x,y;
 for(let j=0;j<288;j++){
   const u=span/2+fract(a+j*.754877666)*(512-span);
   const v=span/2+fract(b+j*.569840291)*(512-span);
   let sum=0,squares=0;
   for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){
     const row=Math.floor(v+dy*span*.15),col=Math.floor(u+dx*span*.15);
     const h=bank[row*512+col];
     heights[(dy+3)*7+dx+3]=h;
     sum+=h;squares+=h*h;
   }
   let xx=0,yy=0,xy=0,edges=0;
   for(let r=1;r<6;r++)for(let c=1;c<6;c++){
     const i=r*7+c;
     const dx=heights[i+1]-heights[i-1],dy=heights[i+7]-heights[i-7];
     xx+=dx*dx;yy+=dy*dy;xy+=dx*dy;
     edges+=Math.sqrt(dx*dx+dy*dy);
   }
   const power=xx+yy+1;
   const line=Math.sqrt((xx-yy)**2+4*xy*xy)/power;
   const direction=((xx-yy)*tx+2*xy*ty)/power;
   const coverage=edges*edges/(25*power);
   const variance=(squares-sum*sum/49)/49;
   const quality=variance/(variance+21)*power/(power+180);
   const match=quality*(1.2-.48*Math.abs(line-alignment)-.56*Math.abs(coverage-density)
       +.18*direction+.23*fract(7*a+3*b+j*.343));
   if(match>best){best=match;x=u;y=v}
 }
 return [id,Math.round(x*128),Math.round(y*128),level];
}
function useLocalFields(){
 return nativeDecoder && (typeof document==='undefined'||!document.documentElement?.dataset?.embeddedFields);
}
function regionSpan(id,level){
 // The embedded maps need wider footprints to retain fine structure.
 const native=256*(1<<level)*512/(id===0?10000:16384);
 return useLocalFields()?native:Math.max(48+level*28,native);
}

// Standalone HTML and installations without the big cache use wider
// windows on the same six embedded maps, still chosen by the score.
function embeddedRegion([id,u,v,level]){
 const bank=new Uint8Array(dsp.memory.buffer,dsp.fields_ptr()+id*512*512,512*512);
 const tile=new Uint8Array(256*256);
 const span=Math.max(48+level*28,regionSpan(id,level));
 const center=c=>Math.max(span/2,Math.min(512-span/2,c/128))-.5;
 const cx=center(u),cy=center(v);
 let low=255,high=0;
 for(let y=0;y<256;y++)for(let x=0;x<256;x++){
   const i=Math.round(cx+(x-127.5)*span/256);
   const j=Math.round(cy+(y-127.5)*span/256);
   const h=bank[Math.min(511,Math.max(0,j))*512+Math.min(511,Math.max(0,i))];
   low=Math.min(low,h);high=Math.max(high,h);
   tile[256*y+x]=h;
 }
 const scale=255/Math.max(1,high-low);
 return tile.map(h=>Math.round((h-low)*scale));
}
async function prepareRegion(slot,item){
 const s=routeScore(item.n===0 ? .19 : item.n);
 const spec=locate(item.n,item.mode,item.key,s);
 const [id,u,v,level]=spec;
 // One chart travels with its tile across both halves of a handoff.
 // The last two components steer orientation and the type of fold.
 item.chart=[u/65535,v/65535,
   6.283*(s[18]+s[13]+u/65535)+.71*level,
   Math.sin(9*s[19]-7*s[20]+2.4*id+v/10430+.81*level)];
 let pixels;
 if(useLocalFields()){
   const body=new DataView(new ArrayBuffer(8));
   spec.forEach((v,i)=>body.setUint16(2*i,v,true));
   try{
     const response=await fetch('/region',{method:'POST',body});
     if(response.ok)pixels=new Uint8Array(await response.arrayBuffer());
   }catch{ /* Local cache unavailable. */ }
 }
 if(regions[slot]!==item)return; // seek, method, seed or track change
 if(pixels?.length!==65536)pixels=embeddedRegion(spec);
 gl.activeTexture(gl.TEXTURE4);
 gl.bindTexture(gl.TEXTURE_2D_ARRAY,regionTexture);
 gl.texSubImage3D(gl.TEXTURE_2D_ARRAY,0,0,0,slot,256,256,1,gl.RED,gl.UNSIGNED_BYTE,pixels);
 gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
 gl.activeTexture(gl.TEXTURE0);
 item.ready=true;
}
function ensureRegions(base,mode,key){
 for(let n=base;n<=base+2;n++){
   const slot=n%3,item=regions[slot];
   if(item&&item.n===n&&item.mode===mode&&item.key===key)continue;
   const next={n,mode,key,ready:false};
   regions[slot]=next;
   next.loaded=prepareRegion(slot,next);
 }
}
function exploreFrame(t,mode,key,dt){
 if(!effects.explore&&!exploreMix){
   gl.uniform4f(uniform.voyage,0,0,0,0);
   return;
 }
 const pos=routePosition(t),base=Math.floor(pos);
 ensureRegions(base,mode,key);
 const a=base%3,b=(base+1)%3;
 gl.uniform4fv(uniform.chartA,regions[a].chart);
 gl.uniform4fv(uniform.chartB,regions[b].chart);
 if(!regions[a].ready||!regions[b].ready)exploreMix=0;
 else exploreMix=Math.max(0,Math.min(1,exploreMix+(effects.explore?1:-1)*dt*1.7));
 gl.uniform4f(uniform.voyage,a,b,pos-base,exploreMix*exploreMix*(3-2*exploreMix));
}
