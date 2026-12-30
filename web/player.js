const $ = id => document.getElementById(id);
const value = id => +$(id).value;
const wasm = Uint8Array.from(atob('__WASM__'), c=>c.charCodeAt(0));
const dsp = new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports;
const N=2048;
let ctx, gain, frameCount=0, period=.5, seed=3, hasArt=false;
let playing=false, cursor=0, scheduled=0, start=0, queue=[], exporting=false, loading=false;
let notice,lastParams,sourceAudio;
function say(message,delay=3500){
 clearTimeout(notice);
 $('info').textContent=message;
 if(delay)notice=setTimeout(()=>say('',0),delay);
}
function config(){
 return [ctx.sampleRate,period,value('layers'),value('chaos')/100,value('mix')/100,seed,value('world')];
}
function dspBlock(frame,params){
 const ptr=dsp.process(frame,...params);
 return new Float32Array(dsp.memory.buffer,ptr,N*2+18);
}
function playhead(){
 return playing? Math.max(cursor,Math.min(frameCount,(ctx.currentTime-start)*ctx.sampleRate)):cursor;
}
function icon(){
 $('play').innerHTML='<svg viewBox="0 0 24 24"><path d="'+(playing?'M6 4h4v16H6zM14 4h4v16h-4z':'M6 4v16l13-8z')+'"/></svg>';
}
function stop(){
 cursor=Math.floor(playhead());
 playing=false;
 for(const item of queue)item.node.stop();
 queue=[];lastParams=null;
 icon();
}
function play(){
 if(!frameCount || exporting)return;
 ctx.resume();
 if(cursor>=frameCount){cursor=0;camera=null}
 start=ctx.currentTime+.05-cursor/ctx.sampleRate;
 scheduled=cursor;playing=true;icon();pump();
}
// Schedule exact sample boundaries ahead of the display clock.
function pump(){
 if(!playing)return;
 const now=ctx.currentTime;
 while(queue.length && queue[0].end<=now)queue.shift();
 if(playhead()>=frameCount){stop();return}
 while(scheduled<frameCount && start+scheduled/ctx.sampleRate<now+.35){
   const params=config();
   // Bridge edits over one block rather than switching grains mid-wave.
   const old=lastParams && params.some((x,i)=>x!==lastParams[i])
     ? block(scheduled,lastParams).slice() : null;
   const data=block(scheduled,params);
   lastParams=params;
   if(old)for(let i=0;i<2*N;i++)data[i]=old[i]+(data[i]-old[i])*(i%N)/N;
   const count=Math.min(N,frameCount-scheduled);
   const buffer=ctx.createBuffer(2,count,ctx.sampleRate);
   buffer.copyToChannel(data.subarray(0,count),0);
   buffer.copyToChannel(data.subarray(N,N+count),1);
   const node=ctx.createBufferSource();
   node.buffer=buffer;node.connect(gain);
   const at=start+scheduled/ctx.sampleRate;
   if(at<ctx.currentTime)start+=ctx.currentTime-at+.02;
   node.start(start+scheduled/ctx.sampleRate);
   scheduled+=count;
   queue.push({node,params,end:start+scheduled/ctx.sampleRate,levels:data.slice(2*N)});
 }
}
setInterval(pump,40);
function toggle(){if(loading)return;if(playing)stop();else play()}
$('play').onclick=toggle;
$('seek').oninput=()=>{
 const resume=playing;
 stop();cursor=Math.floor(value('seek')*ctx.sampleRate);camera=null;
 if(resume)play();
};
$('volume').oninput=()=>gain.gain.setTargetAtTime(value('volume')/100,ctx.currentTime,.015);
const clock=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0');

// Some taggers put an ID3v2 tag before the native FLAC metadata and
// an ID3v1 tag after the last frame. Keep the original file untouched.
function flacStream(bytes){
 let i=0;
 while(i+10<=bytes.length && bytes[i]===73 && bytes[i+1]===68 && bytes[i+2]===51){
   let size=0;
   for(let j=i+6;j<i+10;j++){
     if(bytes[j]>127)return;
     size=size*128+bytes[j];
   }
   i+=10+size+(bytes[i+3]===4 && (bytes[i+5]&16)?10:0);
 }
 if(i+42>bytes.length || new DataView(bytes.buffer,bytes.byteOffset+i).getUint32(0)!==0x664c6143)return;
 const tail=bytes.length-128;
 const tagged=tail>=i+42 && bytes[tail]===84 && bytes[tail+1]===65 && bytes[tail+2]===71;
 return bytes.subarray(i,tagged?tail:bytes.length);
}

// If a chunk was zeroed in transit, keep complete fixed-block frames
// on both sides. Renumbering needs fresh header and frame checksums.
// Only take this path for a large hole in the audio, never for metadata.
function recoverFlac(b){
 const view=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if((view.getUint32(4)&0x7fffffff)!==34 || view.getUint16(8)!==view.getUint16(10))return;
 let start=4,last=false;
 while(!last){
   if(start+4>b.length)return;
   last=!!(b[start]&128);
   start+=4+(view.getUint32(start)&0xffffff);
 }
 if(b[start]!==255 || b[start+1]!==248)return;
 let zeros=0;
 for(let i=start;i<b.length && zeros<65536;i++)zeros=b[i]===0?zeros+1:0;
 if(zeros<65536)return;

 function table(width,poly){
   return Uint16Array.from({length:256},(_,x)=>{
     x<<=width-8;
     for(let j=0;j<8;j++)x=(x<<1)^((x&(1<<(width-1)))?poly:0);
     return x&((1<<width)-1);
   });
 }
 const crc8=table(8,7),crc16=table(16,0x8005);
 function crc(data,i,end,t){
   let sum=0;
   if(t===crc8)for(;i<end;i++)sum=t[sum^data[i]];
   else for(;i<end;i++)sum=((sum<<8)&65535)^t[(sum>>>8)^data[i]];
   return sum;
 }
 const out=new Uint8Array(b.length);
 out.set(b.subarray(0,42));
 out[4]=128;out.fill(0,12,18);out.fill(0,26,42); // No stale seek table, sizes or MD5
 const block=view.getUint16(8);
 let pos=42,frames=0,count=0,previous;
 function append(end){
   if(!previous)return;
   const {at,n,header,samples}=previous;
   if(end<header+3 || crc(b,at,end,crc16)!==0)return;
   // FLAC stores fixed block indices in a UTF-8-like integer.
   const length=frames<128?1:Math.ceil((Math.log2(frames+1)-1)/5);
   if(length>n)return;
   const dest=pos;
   out.set(b.subarray(at,at+4),pos);pos+=4;
   let id=frames++;
   for(let j=length-1;j>0;j--){out[pos+j]=128|(id&63);id>>>=6}
   out[pos]=length===1?id:(256-(256>>length))|id;
   pos+=length;
   out.set(b.subarray(at+4+n,header),pos);pos+=header-at-4-n;
   out[pos]=crc(out,dest,pos,crc8);pos++;
   out.set(b.subarray(header+1,end-2),pos);pos+=end-3-header;
   const check=crc(out,dest,pos,crc16);
   out[pos++]=check>>>8;out[pos++]=check&255;
   count+=samples;
 }
 for(let at=start;at+8<=b.length;at++){
   if(b[at]!==255 || b[at+1]!==248 || (b[at+3]&15)!==(b[start+3]&15))continue;
   const code=b[at+2]>>>4,rate=b[at+2]&15;
   const n=b[at+4]<128?1:Math.clz32((~b[at+4]&255)<<24);
   if(!code || rate===15 || !n || n>6 || (n===1 && b[at+4]>=128))continue;
   const size=at+4+n;
   const header=size+(code===6?1:code===7?2:0)+(rate===12?1:rate>=13?2:0);
   if(header>=b.length || crc(b,at,header,crc8)!==b[header])continue;
   const samples=code===1?192:code<6?576<<(code-2):code===6?b[size]+1:
     code===7?view.getUint16(size)+1:256<<(code-8);
   if(samples>block)continue;
   append(at);
   previous={at,n,header,samples};
 }
 append(b.length);
 const declared=(b[21]&15)*2**32+view.getUint32(22);
 const rate=view.getUint32(18)>>>12;
 if(!rate || !count || count>=declared || count>0xffffffff)return;
 out[21]&=240;
 new DataView(out.buffer).setUint32(22,count);
 return {bytes:out.subarray(0,pos),skipped:(declared-count)/rate};
}

// Locate JPEG or PNG payloads only inside known picture metadata.
function artwork(bytes){
 const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const str=i=>String.fromCharCode(...bytes.subarray(i,i+4));
 const int=i=>view.getUint32(i);
 const sync=i=>(bytes[i]<<21)+(bytes[i+1]<<14)+(bytes[i+2]<<7)+bytes[i+3];
 function image(i,end,payload=bytes){
   const header=new DataView(payload.buffer,payload.byteOffset,payload.byteLength);
   end=Math.min(end,payload.length);
   for(;i+4<=end;i++){
     if(header.getUint32(i)===0x89504e47)return new Blob([payload.subarray(i,end)],{type:'image/png'});
     if((header.getUint32(i)>>>8)===0xffd8ff)return new Blob([payload.subarray(i,end)],{type:'image/jpeg'});
   }
 }
 if(str(0).startsWith('ID3')){
   const end=Math.min(10+sync(6),bytes.length);
   for(let i=10;i+10<=end;){
     const n=bytes[3]===4?sync(i+4):int(i+4);
     if(str(i)==='APIC')return image(i+10,i+10+n);
     if(!n)break;
     i+=10+n;
   }
 }
 if(str(0)==='fLaC'){
   for(let i=4;i+4<=bytes.length;){
     const end=i+4+(int(i)&0xffffff);
     if((bytes[i]&127)===6)return image(i+4,end);
     if(bytes[i]&128)break;
     i=end;
   }
 }
 if(str(0)==='OggS'){
   // Reassemble the comment packet across Ogg page boundaries.
   let parts=[],size=0;
   for(let p=0;p+27<=bytes.length && str(p)==='OggS';){
     const n=bytes[p+26],table=p+27;
     p=table+n;
     for(let j=0;j<n;j++){
       const len=bytes[table+j];
       if(p+len>bytes.length || size>24000000)return;
       parts.push(bytes.subarray(p,p+len));size+=len;p+=len;
       if(len<255){
         const packet=new Uint8Array(size);
         let pos=0;
         for(const part of parts){packet.set(part,pos);pos+=part.length}
         const head=new TextDecoder().decode(packet.subarray(0,8));
         if(head==='OpusTags'||head.startsWith('\x03vorbis')){
           const tags=new TextDecoder().decode(packet);
           const match=/metadata_block_picture=([a-z0-9+/]+=*)/i.exec(tags);
           if(!match)return;
           try{
             const pic=Uint8Array.from(atob(match[1]),c=>c.charCodeAt(0));
             return image(0,pic.length,pic);
           }catch{return}
         }
         if(!head.startsWith('OpusHead')&&!head.startsWith('\x01vorbis'))return;
         parts=[];size=0;
       }
     }
   }
 }
 if(str(4)==='ftyp'){
   for(let i=4;i+4<bytes.length;i++){
     if(bytes[i]===99 && str(i)==='covr'){
       const picture=image(i+4,i-4+int(i-4));
       if(picture)return picture;
     }
   }
 }
}
// Estimate a beat interval from positive energy changes at 100 Hz.
function tempo(pcm,rate){
 const env=[],hop=Math.floor(rate/100);
 let prev=0;
 for(let i=0;i+hop<Math.min(pcm.length,rate*75);i+=hop){
   let sum=0;
   for(let j=i;j<i+hop;j+=4)sum+=Math.abs(pcm[j]);
   env.push(Math.max(0,sum-prev));prev=sum;
 }
 let best=0,lag=50;
 for(let k=32;k<=84;k++){
   let score=0;
   for(let j=k;j<env.length;j++)score+=env[j]*env[j-k];
   if(score>best){best=score;lag=k}
 }
 return lag*hop/rate;
}
const nativeDecoder=typeof document!=='undefined' && document.documentElement?.dataset?.decoder==='ffmpeg';
async function decodeTrack(bytes){
 if(nativeDecoder){
   say('Decoding with FFmpeg…',0);
   try{
     const response=await fetch('/decode',{
       method:'POST',headers:{'X-Audio-Rate':String(ctx.sampleRate)},body:bytes
     });
     if(!response.ok)throw Error('FFmpeg returned '+response.status);
     const stereo=new Float32Array(await response.arrayBuffer());
     if(!stereo.length || stereo.length%2)throw Error('Incomplete stereo data');
     const length=stereo.length/2;
     return {decoder:'FFmpeg',length,duration:length/ctx.sampleRate,copyTo(pcm){
       for(let i=0;i<length;i++){
         pcm[i]=stereo[2*i];pcm[i+length]=stereo[2*i+1];
       }
     }};
   }catch(err){
     console.warn(err);
     say('Trying browser decoder…',0);
   }
 }
 const buffer=bytes.byteLength===bytes.buffer.byteLength?bytes.buffer:bytes.slice().buffer;
 const audio=await ctx.decodeAudioData(buffer);
 return {decoder:'Web Audio',length:audio.length,duration:audio.duration,copyTo(pcm){
   pcm.set(audio.getChannelData(0));
   pcm.set(audio.getChannelData(audio.numberOfChannels>1?1:0),audio.length);
 }};
}

async function load(files){
 if(loading||exporting)return;
 document.body.classList.remove('clean');
 if(files.length===1&&/\.json$/i.test(files[0].name))return importPresetFile(files[0]);
 const pics=files.filter(f=>f.type.startsWith('image/')||/\.(jpe?g|png|webp|avif|bmp)$/i.test(f.name));
 const songs=files.filter(f=>!pics.includes(f));
 if(pics.length>1||songs.length>1||!files.length)return say('Choose one track and up to one image.');
 loading=true;
 try{
   let art=pics[0],audio,source,skipped=0;
   if(songs.length){
     if(!ctx){
       ctx=new AudioContext();
       gain=ctx.createGain();gain.gain.value=value('volume')/100;
       gain.connect(ctx.destination);
     }
     ctx.resume();
     stop();say('Decoding audio…',0);
     const bytes=new Uint8Array(await songs[0].arrayBuffer());
     const flac=flacStream(bytes);
     art ||= (flac && artwork(flac)) || artwork(bytes);
     const recovered=flac && recoverFlac(flac);
     skipped=recovered?.skipped || 0;
     source=nativeDecoder && flac?new Blob([recovered?.bytes??flac]):songs[0];
     audio=await decodeTrack(recovered?.bytes ?? flac ?? bytes);
   }
   let bitmap;
   if(art){
     try{bitmap=await createImageBitmap(art)}
     catch(err){if(!audio)throw err}
   }
   if(audio){
     stop();
     const count=audio.length;
     const ptr=dsp.reserve(count);
     const pcm=new Float32Array(dsp.memory.buffer,ptr,2*count);
     audio.copyTo(pcm);
     period=tempo(pcm.subarray(0,count),ctx.sampleRate);
     const hop=dsp.score_hop();
     const scorePtr=dsp.analyse(ctx.sampleRate);
     steps=ctx.sampleRate/hop;
     timeline=new Float32Array(dsp.memory.buffer,scorePtr,stride*Math.ceil(count/hop)).slice();
     frameCount=count;cursor=0;camera=null;
     sourceAudio=source;
     detailCurve=planDetail();
     resetJourney();
     $('track').textContent=songs[0].name.replace(/\.[^.]*$/,'');
     $('track').title=$('track').textContent+' · '+audio.decoder;
     $('seek').max=audio.duration;
     $('duration').textContent=clock(audio.duration);
     $('intro').hidden=true;$('open').hidden=$('player').hidden=false;
   }
   hasArt=!!bitmap;
   if(bitmap){upload(bitmap);bitmap.close()}
   if(!audio)return say('Artwork loaded. Drop it with a track to pair them.');
   const warning=skipped?' · Skipped '+skipped.toFixed(1)+' s of damaged audio':'';
   const imageStatus=hasArt?'Artwork loaded':art?'Unreadable artwork · using mineral strata':'Mineral strata';
   $('track').title+=warning;
   if(ctx.state==='running'){
     say(audio.decoder+warning+' · '+imageStatus+' · '+Math.round(60/period)+' BPM · H hides controls',skipped?10000:3500);
     play();
   }else{icon();say('Press play to start audio.'+warning)}
 }catch(err){
   console.error(err);
   say(!songs.length?'Could not read the image.':nativeDecoder?
     'Could not load audio with FFmpeg or the browser. Check the launcher window.':
     'Browser decoding failed. Open the FFmpeg launcher for more formats.',7000);
 }finally{loading=false}
}
$('accent').onclick=$('open').onclick=()=>$('files').click();
$('files').onchange=e=>{load([...e.target.files]);e.target.value=''};
window.ondragover=e=>{e.preventDefault();document.body.classList.add('drag')};
window.ondragleave=e=>{if(!e.relatedTarget)document.body.classList.remove('drag')};
window.ondrop=e=>{e.preventDefault();document.body.classList.remove('drag');load([...e.dataTransfer.files])};

async function renderWav(params,progress){
   const rate=params[0];
   const wav=new ArrayBuffer(44+frameCount*4),v=new DataView(wav);
   const word=(offset,s)=>[...s].forEach((c,i)=>v.setUint8(offset+i,c.charCodeAt(0)));
   word(0,'RIFF');v.setUint32(4,wav.byteLength-8,true);word(8,'WAVEfmt ');
   v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,2,true);
   v.setUint32(24,rate,true);v.setUint32(28,rate*4,true);v.setUint16(32,4,true);
   v.setUint16(34,16,true);word(36,'data');v.setUint32(40,frameCount*4,true);
   for(let j=0;j<frameCount;j+=N){
     const data=block(j,params);
     for(let i=0;i<Math.min(frameCount-j,N);i++)for(let ch=0;ch<2;ch++)
       v.setInt16(44+4*(i+j)+2*ch,Math.round(Math.max(-1,Math.min(1,data[i+N*ch]))*32767),true);
     if(j%(N*32)===0){
       progress(j/frameCount);
       await new Promise(resolve=>setTimeout(resolve,0));
     }
   }
   return wav;
}
$('save').onclick=async()=>{
 if(!frameCount||exporting||loading)return;
 exporting=true;stop();
 try{
   const params=config();
   const method=$('world').selectedOptions[0].textContent;
   const wav=await renderWav(params,p=>say('Rendering WAV · '+Math.floor(100*p)+'%',0));
   const link=document.createElement('a');
   link.href=URL.createObjectURL(new Blob([wav],{type:'audio/wav'}));
   link.download=$('track').textContent+' - '+method+'.wav';
   link.click();setTimeout(()=>URL.revokeObjectURL(link.href),30000);say('WAV rendered');
 }catch(e){say('Export failed. Try a shorter track.');console.error(e)}
 finally{exporting=false}
};
let chill=false,tone=1,noWobble=false;
$('noWobble').onclick=()=>{
 noWobble=!noWobble;
 $('noWobble').setAttribute('aria-pressed',String(noWobble));
};
function setChill(on){
 chill=on;
 $('chillTab').dataset.active=String(on);
 $('fullMotion').setAttribute('aria-pressed',String(!on));
 $('chill').setAttribute('aria-pressed',String(on));
}
function setTone(index){
 tone=index;
 for(const button of $('palette').children)
   button.setAttribute('aria-pressed',String(+button.dataset.tone===tone));
 setChill(true);
}
$('chill').onclick=()=>setChill(true);
$('fullMotion').onclick=()=>setChill(false);
for(const button of document.querySelectorAll('#palette button'))
 button.onclick=()=>setTone(+button.dataset.tone);
for(const control of document.querySelectorAll('label input[type=range]')){
 const update=()=>control.previousElementSibling.textContent=control.value+(control.id==='layers'?'×':'%');
 control.oninput=()=>{
   update();
   if($('chillPanel').contains(control))setChill(true);
 };
 update();
}
$('resetChill').onclick=()=>{
 for(const control of $('chillPanel').querySelectorAll('input')){
   control.value=control.defaultValue;
   control.oninput();
 }
 setTone(1);
};
// A click enables the effect and exposes its settings. Keyboard toggles
// leave the scene unobstructed, including with the controls hidden.
const effects={explore:false,glow:false,bass:false,funnel:false};
let openPanel=null;
function showPanel(name){
 if(openPanel){
   $(openPanel+'Panel').hidden=true;
   $(openPanel+'Settings').setAttribute('aria-expanded','false');
 }
 openPanel=name;
 if(name){
   $('chillTab').open=false;
   $(name+'Panel').hidden=false;
   $(name+'Settings').setAttribute('aria-expanded','true');
 }
}
function setEffect(name,on,open=false){
 effects[name]=on;
 $(name).setAttribute('aria-pressed',String(on));
 if(open||openPanel===name)showPanel(open&&on?name:null);
}
for(const name of Object.keys(effects)){
 $(name).onclick=()=>setEffect(name,!effects[name],true);
 $(name+'Settings').onclick=()=>setEffect(name,true,openPanel!==name);
}
$('chillTab').ontoggle=()=>{
 if($('chillTab').open)showPanel(null);
};
window.onpointerdown=e=>{
 if(e.target===$('sky'))return;
 if(!$('chillTab').contains(e.target))$('chillTab').open=false;
 if(openPanel&&!$(openPanel+'Tab').contains(e.target))showPanel(null);
};
$('world').onchange=()=>{
 worldChanged();
 const option=$('world').selectedOptions[0];
 say(option.textContent+' · '+option.dataset.hint,3200);
};
$('mutate').onclick=()=>{seed=1+Math.floor(Math.random()*999);say('Seed '+seed,1500)};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen();
$('sky').onclick=()=>{
 if(openPanel){showPanel(null);return}
 if($('chillTab').open){$('chillTab').open=false;return}
 document.body.classList.toggle('clean');
};
window.onkeydown=e=>{
 if($('videoDialog').open||$('presetDialog').open)return;
 if(e.target===$('presetPicker')&&e.code!=='KeyP')return;
 if(e.code==='KeyP'&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey&&!picking){$('presets').click();return}
 if(picking){if(e.code==='Escape')setPicking(false);return}
 if(!e.altKey&&!e.ctrlKey&&!e.metaKey&&/^Digit[1-9]$/.test(e.code)){
   const digit=Number(e.code.slice(-1));
   if(digit>shortcutWidth)return;
   const index=digit-1+(e.shiftKey?shortcutWidth:0);
   if(index>=worldCount)return;
   e.preventDefault();
   $('world').selectedIndex=index;
   $('world').onchange();
   return;
 }
 if(e.code==='Space'&&e.target.matches('summary,button,select,input')&&e.target.matches(':focus-visible'))return;
 if(e.code==='Space'){e.preventDefault();toggle()}
 if(e.code==='KeyF')$('full').click();
 if(e.code==='KeyH')$('sky').click();
 if(e.code==='KeyC'&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey)setChill(!chill);
 if(!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey){
   const effect={KeyE:'explore',KeyG:'glow',KeyB:'bass',KeyU:'funnel'}[e.code];
   if(effect)setEffect(effect,!effects[effect]);
 }
 if(e.code==='KeyW'&&!e.repeat&&!e.altKey&&!e.ctrlKey&&!e.metaKey)$('noWobble').click();
 if(e.code==='Escape'){
   document.body.classList.remove('clean');
   if(openPanel){
     const button=$(openPanel+'Settings');
     showPanel(null);
     button.focus();
   }
   if($('chillTab').open){
     $('chillTab').open=false;
     $('chillTab').querySelector('summary').focus();
   }
 }
};
