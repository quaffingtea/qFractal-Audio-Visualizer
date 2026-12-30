// Build both HTML pages first and put FFmpeg on PATH.
const {spawn,execFileSync}=require('node:child_process');
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const {once}=require('node:events');
let server;
// File descriptors also work on systems that disallow socket pairs.
function execute(bin,args,input=''){
 const dir=fs.mkdtempSync('target/decoder-');
 fs.writeFileSync(dir+'/in',input);
 const src=fs.openSync(dir+'/in','r'),dest=fs.openSync(dir+'/out','w');
 try{
   execFileSync(bin,args,{stdio:[src,dest,'inherit']});
   return fs.readFileSync(dir+'/out');
 }finally{
   fs.closeSync(src);fs.closeSync(dest);fs.rmSync(dir,{recursive:true});
 }
}
async function connect(){
 if(!process.argv.includes('--stdio')){
   server=spawn('target/release/audio-fractal',['--no-open'],{stdio:['ignore','pipe','inherit']});
   const [intro]=await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Launcher failed')})]);
   const url=String(intro).match(/http:\/\/[\d.]+:\d+/)[0];
   return {url,request:fetch};
 }
 // Exercise the identical Rust request handler without binding sockets.
 const exe='target/test-decoder'+(process.platform==='win32'?'.exe':'');
 execute('rustc',['--edition=2021','-Adead_code','-o',exe,'-'],`
   #[path="src/server.rs"] mod server;
   fn main() {
     server::respond(std::io::stdin(), std::io::stdout(), "localhost:8000", server::has_fd().unwrap()).unwrap();
   }`);
 const url='http://localhost:8000';
 return {url,request:async(address,{method='GET',headers={},body=''}={})=>{
   const data=Buffer.from(body);
   const fields={Host:'localhost:8000','Content-Length':data.length,...headers};
   const head=method+' '+new URL(address).pathname+' HTTP/1.1\r\n'+Object.entries(fields).map(([k,v])=>k+': '+v+'\r\n').join('')+'\r\n';
   const raw=execute(exe,[],Buffer.concat([Buffer.from(head),data]));
   return new Response(raw.subarray(raw.indexOf('\r\n\r\n')+4),{status:Number(raw.toString('ascii',9,12))});
 }};
}
(async()=>{
 const {url,request}=await connect();
 const page=await (await request(url)).text();
 const decoder=page.match(/data-decoder="(\w+)"/)[1];
 assert.equal(decoder,'ffmpeg');
 const volume=await (await request(url+'/3d')).text();
 assert(volume.includes('<title>Audio Fractal 3D</title>'));
 assert(volume.includes('data-decoder="ffmpeg"'));
 const code=page.split('<script>')[1].split('</script>')[0];
 const ctx={sampleRate:48000,decodeAudioData(){throw Error('Unexpected browser fallback')}};
 const context=vm.createContext({ctx,document:{documentElement:{dataset:{decoder}}},Blob,console,say(){},TextDecoder,atob,
   fetch:(path,opts)=>request(url+path,{...opts,headers:{...opts.headers,Origin:url}})});
 vm.runInContext(code.slice(code.indexOf('function flacStream'),code.indexOf('async function load')),context);
 assert.equal(vm.runInContext('nativeDecoder',context),true);
 const rejected=await request(url+'/decode',{method:'POST',headers:{Origin:'https://example.org','X-Audio-Rate':'48000'},body:'bad'});
 assert.equal(rejected.status,404);
 // Use the player's own runtime probe search against the packaged maps.
 const embedded=page.includes('data-embedded-fields="1"');
 if(!fs.existsSync('inspiration'))assert(embedded);
 const route=code.slice(code.indexOf('function locate('),code.indexOf('async function prepareRegion'));
 const bank=fs.readFileSync('assets/fields.r8');
 const {locate,embeddedRegion}=vm.runInNewContext(route+';({locate,embeddedRegion})',{
   document:{documentElement:{dataset:{embeddedFields:embedded?'1':''}}},
   dsp:{fields_ptr:()=>0,memory:{buffer:bank.buffer.slice(bank.byteOffset,bank.byteOffset+bank.length)}},
   nativeDecoder:true,routeScore:()=>[0,.4,.6,.7,.15,.25,-.2,0,.2,.3,0,0,0,.36,.25,0,0,.4,.11,-.14,.13]
 });
 const region=(spec,origin=url)=>{
   const body=Buffer.alloc(8);
   spec.forEach((v,i)=>body.writeUInt16LE(v,2*i));
   return request(url+'/region',{method:'POST',headers:{Origin:origin},body});
 };
 assert.equal((await region([0,0,0,0],'https://example.org')).status,404);
 assert.equal((await region([6,0,0,0])).status,404);
 assert.equal((await region([0,0,0,6])).status,404);
 for(let mode=8;mode<14;mode++){
   const spec=locate(0,mode,3);
   const tile=embeddedRegion(spec);
   assert.equal(tile.length,256*256);
   assert(tile.includes(0)&&tile.includes(255));
   if(embedded)continue;
   const sample=await region(spec);
   assert.equal(sample.status,200,'field '+mode);
   const patch=new Uint8Array(await sample.arrayBuffer());
   assert.equal(patch.length,256*256);
   assert(patch.some(x=>x===255)&&patch.some(x=>x===0));
   for(const level of [4,5]){
     const wide=await region([...spec.slice(0,3),level]);
     assert.equal(wide.status,200,'wide field '+mode+' level '+level);
     assert.equal((await wide.arrayBuffer()).byteLength,256*256);
   }
 }
 console.log('Passed score-selected windows on six embedded fields'+(embedded?'':' and local caches'));
 // Create a fixed-block FLAC with enough frames to exercise frame renumbering.
 const ffmpeg=process.env.FFMPEG||'ffmpeg';
 const scratch=fs.mkdtempSync('target/decoder-fixture-'),file=scratch+'/sample.flac';
 try{
   execute(ffmpeg,['-v','error','-f','lavfi','-i','anoisesrc=seed=42:duration=16:sample_rate=44100',
     '-f','lavfi','-i','color=blue:size=16x16:duration=0.04','-map','0:a','-map','1:v',
     '-c:a','flac','-sample_fmt','s16','-c:v','mjpeg','-disposition:v','attached_pic',file]);
   const id3=Buffer.from([73,68,51,3,0,0,0,0,0,0]);
   const input=new Uint8Array(Buffer.concat([id3,fs.readFileSync(file)]));
   const flac=context.flacStream(input);
   assert.equal(flac.byteOffset,id3.length);
   assert.equal(context.artwork(flac).type,'image/jpeg');
   assert.equal(context.recoverFlac(flac),undefined);
   const middle=Math.floor(flac.length/2);
   flac.fill(0,middle,middle+80000);
   const fixed=context.recoverFlac(flac);
   assert(fixed.skipped>.8&&fixed.skipped<1.3);
   assert.equal(context.recoverFlac(fixed.bytes),undefined);
   const result=await context.decodeTrack(fixed.bytes);
   assert.equal(result.decoder,'FFmpeg');
   assert(Math.abs(result.duration+fixed.skipped-16)<.01);
   const pcm=new Float32Array(2*result.length);
   result.copyTo(pcm);
   for(const sec of [1,6,13]){
     const start=sec*ctx.sampleRate;
     assert(pcm.subarray(start,start+4800).some(v=>Math.abs(v)>.001));
   }
   for(const [format,codec] of [['aiff','pcm_s16be'],['wv','wavpack'],['asf','wmav2']]){
     const dir=fs.mkdtempSync('target/format-'),out=dir+'/sample.'+format;
     let sample;
     try{
       execute(ffmpeg,['-v','error','-i',file,'-map','0:a:0','-t','2','-c:a',codec,'-f',format,out]);
       sample=fs.readFileSync(out);
     }finally{fs.rmSync(dir,{recursive:true})}
     const decoded=await context.decodeTrack(sample);
     assert(Math.abs(decoded.duration-2)<.15,format+' '+decoded.duration);
   }
 }finally{fs.rmSync(scratch,{recursive:true})}
 console.log('Passed FFmpeg decoding, resampling, damaged FLAC recovery, artwork, AIFF, WavPack and WMA');
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>server?.kill());
