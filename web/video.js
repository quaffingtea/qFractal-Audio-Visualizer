let movieJob=null;
const movieDialog=$('videoDialog');
$('video').onclick=()=>{
 if(!frameCount||exporting||loading)return;
 $('movieMessage').textContent=nativeDecoder?
   'Renders the whole track from the start. Keep this tab and the launcher open.':
   'Open the FFmpeg launcher to export video. The standalone page supports WAV export.';
 $('movieStart').disabled=!nativeDecoder;
 movieDialog.showModal();
};
$('movieCancel').onclick=()=>{
 if(movieJob){
   $('movieMessage').textContent='Cancelling…';
   movieJob.abort();
 }else movieDialog.close();
};
movieDialog.oncancel=e=>{
 if(movieJob){e.preventDefault();$('movieCancel').click()}
};
async function yieldMovie(){
 await new Promise(resolve=>setTimeout(resolve,0));
 movieJob.signal.throwIfAborted();
}

$('movieStart').onclick=async()=>{
 if(!nativeDecoder||!frameCount||exporting||loading)return;
 const resume=playing;
 stop();
 const params=config();
 const [w,h]=$('movieSize').value.split('x').map(Number);
 const fps=value('movieRate'),total=Math.ceil(frameCount*fps/params[0]);
 const processed=value('movieAudio');
 const id=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
 const saved={camera,chillMix,wobbleMix,exploreMix};
 exporting=true;
 movieJob=new AbortController();
 const {signal}=movieJob;
 $('movieOptions').disabled=$('movieStart').disabled=true;
 const meter=$('movieProgress');
 meter.hidden=false;
 const progress=(message,fraction)=>{
   signal.throwIfAborted();
   meter.value=fraction;
   $('movieMessage').textContent=message;
 };
 const post=async(path,body,headers={})=>{
   const res=await fetch('/video/'+path,{method:'POST',signal,body,headers:{'X-Export':id,...headers}});
   const text=await res.text();
   if(!res.ok)throw Error(text||'Export failed. Check the launcher.');
   return text;
 };
 let renderer,started=false;
 try{
   renderer=movieRenderer(params);
   camera=null;chillMix=+chill;wobbleMix=+!noWobble;exploreMix=+effects.explore;
   const audio=processed?await renderWav(params,p=>progress('Rendering processed audio · '+Math.floor(100*p)+'%',p)):sourceAudio;
   progress('Preparing audio and SVT-AV1…',0);
   started=true;
   const kind=await post('start',audio,{'X-Video':[w,h,fps,value('moviePreset'),processed,total].join(',')});
   const pixels=new Uint8Array(w*h*4);
   for(let i=0;i<total;i++){
     progress(kind+' · Frame '+(i+1)+' / '+total+' · '+Math.floor(100*i/total)+'%',i/total);
     await renderer.frame(i/fps,w,h,1/fps);
     if(gl.isContextLost()||gl.drawingBufferWidth!==w||gl.drawingBufferHeight!==h)
       throw Error('Rendering failed. Try a smaller resolution.');
     gl.readPixels(0,0,w,h,gl.RGBA,gl.UNSIGNED_BYTE,pixels);
     if(gl.getError()!==gl.NO_ERROR)throw Error('WebGL could not render the frame. Try a smaller resolution.');
     await post('frame',pixels,{'X-Frame':String(i)});
   }
   progress('Finalizing MKV…',1);
   await post('finish');
   signal.throwIfAborted();
   // A native attachment download streams from disk without a large Blob.
   $('movieId').value=id;
   $('movieDownload').submit();
   movieDialog.close();
   say('MKV rendered · '+kind+' · Download started');
 }catch(e){
   if(started)await fetch('/video/cancel',{method:'POST',headers:{'X-Export':id}}).catch(()=>{});
   if(signal.aborted){movieDialog.close();say('Export cancelled')}
   else{
     console.error(e);
     $('movieMessage').textContent=e.message||'Export failed. Check the launcher.';
   }
 }finally{
   renderer?.restore();
   ({camera,chillMix,wobbleMix,exploreMix}=saved);
   lastDraw=undefined;
   meter.hidden=true;
   $('movieOptions').disabled=$('movieStart').disabled=false;
   movieJob=null;exporting=false;
   if(resume)play();
 }
};
