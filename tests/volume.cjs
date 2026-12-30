// Exercise the packaged 3D player and its GPU resource lifecycle with a
// recording WebGL context. Real shader rendering needs WebGL 2 or GLES 3.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const page=fs.readFileSync('Audio Fractal 3D.html','utf8');
const script=page.split('<script>')[1].split('</script>')[0];
const elements=Object.create(null);
for(const [,id,attrs] of page.matchAll(/ id="(\w+)"([^>]*)>/g))
 elements[id]={replaceChildren(){},append(){},value:attrs.match(/value="(\d+)"/)?.[1],getContext:()=>gl,
   setAttribute(k,v){this[k]=v},click(){this.onclick()},dataset:{}};
const options=[...page.matchAll(/<option value="(\d+)" data-hint="([^"]+)">([^<]+)<\/option>/g)]
  .map(([,value,hint,textContent])=>({value,dataset:{hint},textContent}));
assert.equal(options.length,9);
assert.equal(options[8].textContent,"Mix");
for(const key of ['clarity','cohesion','projection','visual','explorePreserve','raySingle'])
 assert(!elements[key]);
elements.world={options,selectedIndex:0,get value(){return options[this.selectedIndex].value},
 get selectedOptions(){return [options[this.selectedIndex]]}};

let allocations=0,slices=0,active,attached,sampled,second,program,view;
const uniforms={},draws=[];
const gl=new Proxy({
 FRAMEBUFFER_COMPLETE:1,TEXTURE7:7,TEXTURE8:8,TEXTURE_3D:3,
 checkFramebufferStatus(){return 1},
 getShaderParameter(){return true},getProgramParameter(){return true},
 createProgram(){return {}},createTexture(){return {}},createFramebuffer(){return {}},
 useProgram(p){program=p},
 activeTexture(unit){active=unit},
 bindTexture(kind,image){if(kind===3){if(active===8)second=image;else{assert.equal(active,7);sampled=image}}},
 texStorage3D(kind,levels,format,w,h,d){
   assert.deepEqual([w,h,d],[224,224,224]);allocations++;sampled.count=0;
 },
 framebufferTextureLayer(target,attachment,image,level,index){
   if(!index)image.count=0;
   assert.equal(image.count,index);attached=image;
 },
 getUniformLocation:(p,name)=>name,
 viewport(x,y,w,h){view=[w,h]},
 drawArrays(){
   if(program===run('bake.program')){attached.count++;slices++}
   if(program===run('trace.program')){
     assert.equal(sampled.count,224);
     assert.equal(sampled,run('visible.texture'));
     assert.equal(second.count,224);
     assert.equal(second,run('(incoming??visible).texture'));
     if(uniforms.crossing[0]>0)assert.notEqual(second,sampled);
     draws.push(view);
   }
 }
},{get(t,key){
 if(key in t)return t[key];
 if(key.startsWith('uniform'))return (name,...values)=>{
   const v=values.length===1?values[0]:values;
   uniforms[name]=typeof v==='number'?[v]:Array.from(v);
   assert(uniforms[name].every(Number.isFinite),name);
 };
 return ()=>{};
}});
const context=vm.createContext({
 window:{},atob,requestAnimationFrame(){},setInterval(){},clearTimeout(){},setTimeout(){},
 innerWidth:481,innerHeight:319,devicePixelRatio:1,console:{error(e){throw e}},
 document:{getElementById:id=>elements[id],querySelectorAll:()=>[]}
});
const run=code=>vm.runInContext(code,context);
run(script);
assert(run('effects.funnel'));
function frames(count){
 for(let i=0;i<count;i++)run('draw((lastDraw??0)+16)');
}
const select=(n,shiftKey=false)=>context.window.onkeydown({code:'Digit'+n,shiftKey,preventDefault(){}});
frames(13);
assert.equal(draws.length,0);
frames(1);
assert.deepEqual(draws.at(-1),[241,160]);
assert.equal(run('visible.id'),0);
select(2);frames(5);
assert.equal(run('visible.id'),0);
select(3);frames(14);
select(2);frames(9);
assert.equal(run('visible.id'),1);
assert.equal(slices,3*224);
select(1);frames(1);
assert.equal(slices,3*224);
assert.equal(run('visible.id'),0);
// Interrupt several bakes in succession while still displaying the first one.
for(let i=4;i<=8;i++){select(i);frames(2)}
assert.equal(run('visible.id'),0);
frames(12);
assert.equal(run('visible.id'),7);
assert.equal(allocations,3);
select(4,true);
assert.equal(elements.world.selectedIndex,7);
assert.equal(run('cache.size'),3);
context.innerWidth=320;context.innerHeight=640;
elements.funnel.click();
frames(1);
assert.deepEqual(draws.at(-1),[160,320]);
assert.equal(uniforms.flight[3],0);
assert(!run('effects.funnel'));
run(`
 ctx={sampleRate:44100,currentTime:0};
 frameCount=44100;
 const audioPtr=dsp.reserve(frameCount);
 const audio=new Float32Array(dsp.memory.buffer,audioPtr,frameCount*2);
 for(let i=0;i<frameCount;i++)audio[i]=audio[i+frameCount]=.2*Math.sin(i*.012);
 steps=44100/dsp.score_hop();
 const ptr=dsp.analyse(44100);
 timeline=new Float32Array(dsp.memory.buffer,ptr,stride*Math.ceil(frameCount/dsp.score_hop())).slice();
 resetJourney();cursor=22050;camera=null;hasArt=true;aspect=1.5;
 effects.glow=effects.bass=effects.explore=true;
 for(let j=16;j<timeline.length;j+=stride)timeline[j]=1;
`);
for(let i=1;i<=8;i++){
 select(i);frames(14);
 assert.equal(run('visible.id'),i-1);
 assert.equal(run('config()[6]'),+options[i-1].value);
 assert(run('block(0,config()).every(Number.isFinite)'));
}
assert(uniforms.power[0]>0);
const before=uniforms.flight,pose=uniforms.pose;
elements.rayPreserve.value=100;elements.printSize.value=125;
frames(1);
assert.deepEqual(uniforms.flight,before);
assert.deepEqual(uniforms.pose,pose);
assert.deepEqual(uniforms.printMap,[1.5,2.7625,1,1]);
assert.equal(allocations,3);

// An artificial pitch sweep runs through a transition in this short clip.
select(9);
assert.equal(elements.world.selectedIndex,8);
run('for(let i=0;i<route.length;i++)route[i]=3.7*i/steps');
const pair=run('mixAt(.5,seed)');
assert(pair.amount>.4&&pair.amount<.6);
frames(45);
assert.equal(run('visible.id'),pair.from);
assert.equal(run('incoming.id'),pair.to);
assert.equal(uniforms.crossing[0],pair.amount);
assert.equal(run('cache.get(mixAt(.5,seed).after).next'),224);
assert.equal(run('cache.size'),3);
const baked=slices;
run('cursor=40000');
frames(1);
assert.equal(run('visible.id'),pair.to);
assert.equal(uniforms.crossing[0],0);
run('cursor=22050');
frames(1);
assert.equal(uniforms.crossing[0],pair.amount);
assert.equal(slices,baked);

// The same block function is used for scheduling and WAV export. Check
// the beginning and end of both channels against the two solo renders.
const mixPCM=run('block(cursor,config()).slice()');
const solo=id=>run('dspBlock(cursor,[...config().slice(0,6),'+options[id].value+']).slice()');
const a=solo(pair.from),b=solo(pair.to);
const end=run('mixAt((cursor+N)/ctx.sampleRate,seed).amount');
assert(end>pair.amount);
for(const i of [0,317,2047])for(const offset of [0,2048]){
 const k=pair.amount+(end-pair.amount)*i/2048,j=i+offset;
 assert.equal(mixPCM[j],Math.fround(a[j]+k*(b[j]-a[j])));
}
assert.deepEqual(mixPCM,run('block(cursor,config()).slice()'));
elements.mix.value=0;
assert.deepEqual(run('block(cursor,config()).slice(0,4096)'),solo(pair.from).slice(0,4096));
elements.mix.value=54;

// Seeking in arbitrary order and reseeding must leave no path dependence.
const sequence=key=>Array.from({length:24},(_,n)=>run('mixAt('+12*n+','+key+').from'));
run('route.fill(0)');
const order=sequence(3);
for(let start=0;start<24;start+=8)assert.equal(new Set(order.slice(start,start+8)).size,8);
for(let i=1;i<order.length;i++)assert.notEqual(order[i],order[i-1]);
assert.notDeepEqual(sequence(5),order);
assert.equal(run('mixAt(12*22,3).from'),order[22]);
assert.deepEqual(sequence(3),order);
for(let key=1;key<7;key++){run('seed='+key);frames(3)}
select(1);frames(14);
assert.equal(uniforms.crossing[0],0);
assert.equal(run('visible.id'),0);
assert.equal(allocations,3);
console.log('Passed solo and Mix controls, three-slot cache, transition timing, seek replay and stereo blends');
