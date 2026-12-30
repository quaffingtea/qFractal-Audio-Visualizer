const canvas=$('sky'),gl=canvas.getContext('webgl2',{alpha:false,antialias:false});
function compile(fragment){
 const program=gl.createProgram();
 function attach(type,src){
   const shader=gl.createShader(type);
   gl.shaderSource(shader,src);gl.compileShader(shader);
   if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(shader));
   gl.attachShader(program,shader);
 }
 attach(gl.VERTEX_SHADER,`#version 300 es
 void main(){gl_Position=vec4(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.,0.,1.);}`);
 attach(gl.FRAGMENT_SHADER,fragment);
 gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
 return program;
}
const stride=dsp.score_stride();
let timeline,steps;
function readScore(t){
 if(!timeline)return [t,.4,.55,Math.pow(.5+.5*Math.sin(t*.51),5),.3,.24,0,0,0,0,0,0,0,.2,.3,t*.21,0,0,0,0,0,0,0,0];
 const index=Math.min(t*steps,timeline.length/stride-1);
 const first=Math.floor(index)*stride;
 const next=Math.min(first+stride,timeline.length-stride);
 return Float32Array.from({length:stride},(_,i)=>timeline[first+i]+(timeline[next+i]-timeline[first+i])*(index%1));
}

// Centre a Hann window on the audio playhead. Filtering the analysed
// motion (including the accumulated distances) keeps swells in time with the
// track, even after a seek or a missed display frame.
function smoothScore(t,s,windowSize=s){
 const result=readScore(t);
 if(!timeline||!windowSize)return result;
 const radius=Math.round(steps*.95*windowSize*windowSize);
 if(radius>1){
   const pos=Math.min(t*steps,timeline.length/stride-1);
   const center=Math.floor(pos),frac=pos-center;
   const sum=new Float64Array(stride);
   for(let j=1-radius;j<radius;j++){
     const w=(.5+.5*Math.cos(Math.PI*j/radius))/radius;
     const first=(center+j)*stride;
     const a=Math.max(0,Math.min(first,timeline.length-stride));
     const b=Math.max(0,Math.min(first+stride,timeline.length-stride));
     for(let i=0;i<stride;i++)sum[i]+=w*(timeline[a+i]+frac*(timeline[b+i]-timeline[a+i]));
   }
   // Glow and the region search follow the original analysis.
   result.set(sum.subarray(0,16));
   result.set(sum.subarray(21),21);
 }
 result[3]*=1-.55*s; // curvature
 result[8]*=1-.48*s; // lens
 result[9]*=1-.85*s; // agitation
 for(let i=10;i<13;i++)result[i]*=(1-s)**2;
 return result;
}

const distances=[0,7,15]; // drift, zoom and winding
// A pressure front crosses from the lip to the throat in 300 ms.
// Read the past at the playhead, even on the first frame after a seek.
const pressure=new Float32Array(16);
function readPressure(t){
 for(let j=0;j<pressure.length;j++){
   const index=Math.min((t-.02*j)*steps,timeline.length/stride-1);
   if(index<0){pressure[j]=0;continue}
   const a=Math.floor(index)*stride+21,b=Math.ceil(index)*stride+21;
   pressure[j]=timeline[a]+(timeline[b]-timeline[a])*(index%1);
 }
 return pressure;
}
let camera=null;
function visualScore(t,s,speed,wobble=1,suction=0){
 const score=smoothScore(t,s);
 const pull=speed*suction;
 if(!camera)camera={s,speed,pull,offset:[0,0,0],descent:0};
 if(s!==camera.s||speed!==camera.speed||pull!==camera.pull){
   // Scale future movement, never the entire distance already travelled.
   const old=s===camera.s?score:smoothScore(t,camera.s);
   for(const [j,i] of distances.entries())
     camera.offset[j]+=old[i]*camera.speed-score[i]*speed;
   camera.descent+=old[23]*camera.pull-score[23]*pull;
   camera.s=s;camera.speed=speed;camera.pull=pull;
 }
 for(const [j,i] of distances.entries())score[i]=score[i]*speed+camera.offset[j];
 // The three free-moving methods advance through drift, the centred
 // methods primarily through zoom. Never rewind when the bass releases.
 const dive=score[23]*pull+camera.descent;
 score[0]+=.32*dive;
 score[7]+=dive;
 if(wobble<1){
   // Remove rapid deformations after computing camera travel. The
   // distances and the independent Explore route stay sample-aligned.
   const broad=smoothScore(t,s,Math.max(.83,s));
   for(const i of [1,2,3,4,5,6,8,13,14])
     score[i]=broad[i]+wobble*(score[i]-broad[i]);
   for(let i=9;i<=12;i++)score[i]*=wobble; // shear and edge vibrations
 }
 return score;
}

const grade=new Float32Array(4);
let inkThreshold=.35,chillMix=0,wobbleMix=1,lastDraw;

function coverPixels(image){
 const c=document.createElement('canvas');
 c.width=c.height=64;
 const brush=c.getContext('2d');
 brush.drawImage(image,0,0,64,64);
 const pixels=brush.getImageData(0,0,64,64).data;
 // RMS brightness in approximate linear light. Measure once per cover,
 // so a bright detail moving into view can't flash the whole scene.
 let power=0;
 for(let i=0;i<pixels.length;i+=4)
   power+=.2126*pixels[i]**2+.7152*pixels[i+1]**2+.0722*pixels[i+2]**2;
 inkThreshold=Math.max(.025,Math.min(.975,Math.sqrt(power/(64*64))/255));
 return pixels;
}
function upload(bitmap){
 if(!gl)return;
 aspect=bitmap.width/bitmap.height;
 const c=document.createElement('canvas'),s=Math.min(1,2048/Math.max(bitmap.width,bitmap.height));
 c.width=Math.max(1,Math.round(bitmap.width*s));c.height=Math.max(1,Math.round(bitmap.height*s));
 const pen=c.getContext('2d');pen.translate(0,c.height);pen.scale(1,-1);pen.drawImage(bitmap,0,0,c.width,c.height);
 coverSide=Math.min(c.width,c.height);
 measureCover(c);
 gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,c);
 gl.generateMipmap(gl.TEXTURE_2D);
}

function frameTarget(unit,mipmaps){
 const buffer=gl.createFramebuffer(),image=gl.createTexture();
 gl.activeTexture(unit);
 gl.bindTexture(gl.TEXTURE_2D,image);
 gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,mipmaps?gl.LINEAR_MIPMAP_LINEAR:gl.LINEAR);
 for(const dir of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])
   gl.texParameteri(gl.TEXTURE_2D,dir,gl.CLAMP_TO_EDGE);
 return {buffer,resize(w,h){
   gl.activeTexture(unit);
   gl.bindTexture(gl.TEXTURE_2D,image);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
   if(mipmaps)gl.generateMipmap(gl.TEXTURE_2D);
   gl.bindFramebuffer(gl.FRAMEBUFFER,buffer);
   gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,image,0);
 }};
}
function distanceAt(row){
 const i=row*stride;
 return .16*timeline[i]+.031*timeline[i+7]+.067*timeline[i+15];
}
// Plan in song time. A strong change belongs at the midpoint of a
// handoff (n + 0.5), regardless of the travel accumulated up to it.
// Keep the original zoom and winding clock between those changes.
let route;
function planRoute(){
 const count=timeline.length/stride;
 const path=new Float32Array(count);
 let mean=0;
 for(let i=0;i<count;i++)mean+=timeline[i*stride+17];
 const threshold=.035+Math.min(.26,1.08*mean/count);
 const changes=[];
 const contrast=i=>timeline[i*stride+17];
 for(let i=1;i<count-1;i++){
   if(contrast(i)>threshold&&contrast(i)>contrast(i-1)&&contrast(i)>=contrast(i+1))
     changes.push(i);
 }
 // Give the strongest movements room to unfold. A cluster of rapid
 // changes should produce one sweep, without flicking through maps.
 const occupied=new Uint8Array(count),anchors=[];
 changes.sort((a,b)=>contrast(b)-contrast(a));
 for(const i of changes){
   if(occupied[i]||i<.38*steps||count-i<.38*steps)continue;
   const radius=Math.round(steps*(1.65-.82*Math.min(1,contrast(i))));
   occupied.fill(1,Math.max(0,i-radius),i+radius+1);
   anchors.push(i);
 }
 anchors.sort((a,b)=>a-b);
 anchors.push(count-1);
 let start=0,position=0;
 for(const end of anchors){
   const span=distanceAt(end)-distanceAt(start);
   const length=end===count-1?Math.max(start ? .5 : 0,span):
     start===0?Math.floor(span)+.5:Math.max(1,Math.round(span));
   // Accelerate through the change, then linger inside the new field.
   // Each half of the sweep has compact support and zero speed at its rim.
   const radius=Math.min(.48*steps,(end-start)*.5);
   const pulse=x=>Math.max(0,1-x/radius)**2;
   const push=i=>Math.min(.31,contrast(i)*.56);
   const head=start?Math.min(length*.5,push(start)):0,tail=end===count-1?0:push(end);
   const normal=Math.max(0,length-head-tail)/Math.max(span,1e-8);
   for(let i=start;i<end;i++)
     path[i]=position+normal*(distanceAt(i)-distanceAt(start))+
        head*(1-pulse(i-start))+tail*pulse(end-i);
   position+=length;
   path[end]=position;
   start=end;
 }
 return path;
}
function routePosition(t){
 if(!timeline)return .12*t;
 const index=Math.min(t*steps,timeline.length/stride-1);
 const first=route[Math.floor(index)];
 return first+(route[Math.ceil(index)]-first)*(index%1);
}
function routeScore(n){
 if(!timeline)return readScore(n/.12);
 let lo=0,hi=timeline.length/stride-1;
 while(lo<hi){
   const mid=(lo+hi)>>1;
   if(route[mid]<n)lo=mid+1;else hi=mid;
 }
 return readScore(lo/steps);
}
