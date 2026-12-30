// Store a focus in short-axis units. A new pick keeps the existing view
// intact and becomes the fixed point of subsequent changes in scale.
let picking=false;
const framingView={anchor:[0,0],offset:[0,0],scale:1};
function mirroredView(){return value('world')>=3}
function zoomView(scale){
 const v=framingView;
 for(let i=0;i<2;i++)v.offset[i]+=v.anchor[i]*(v.scale-scale);
 v.scale=scale;
}
function pickPoint(x,y,w,h){
 const q=[(2*x-w)/Math.min(w,h),(h-2*y)/Math.min(w,h)];
 framingView.anchor=mirroredView()?q.map(Math.abs):q;
}
function lensSettings(){
 const {offset,scale}=framingView;
 return [offset[0],offset[1],scale,value('flatten')/100];
}
function setPicking(on){
 picking=on;
 document.body.classList.toggle('picking',on);
 if(on){
   showPanel(null);
   say('Click a detail to anchor zoom · Esc cancels',0);
 }else say('');
}
$('viewSettings').onclick=()=>showPanel(openPanel==='view'?null:'view');
$('pick').onclick=()=>setPicking(true);
$('zoom').oninput=()=>{
 zoomView(100/value('zoom'));
 $('zoomReadout').textContent=(value('zoom')/100).toFixed(2)+'×';
};
$('zoom').oninput();
$('centre').onclick=()=>{
 framingView.anchor=[0,0];framingView.offset=[0,0];
 $('zoom').value=100;$('zoom').oninput();
 $('pointName').textContent='Centre';
};
const clickScene=$('sky').onclick;
$('sky').onclick=e=>{
 if(!picking)return clickScene();
 if(!e)return;
 pickPoint(e.clientX,e.clientY,innerWidth,innerHeight);
 setPicking(false);
 $('pointName').textContent='Picked';
 showPanel('view');
};

// A fast attack reveals fine detail. A slower release keeps detail
// between adjacent hits. Compute the envelope once for repeatable seeks.
let detailCurve,coverSide=1;
function planDetail(){
 const count=timeline.length/stride;
 const curve=new Float32Array(count);
 let level=0;
 for(let i=0;i<count;i++){
   const j=i*stride;
   const movement=Math.min(1,(timeline[j+7]-(i?timeline[j-stride+7]:0))*steps/4);
   const target=.33*timeline[j+2]+.21*timeline[j+3]+.28*movement+
     .18*timeline[j+9]+.32*timeline[j+16];
   level+=(target-level)*(1-Math.exp(-1/(steps*(target>level?.035:.56))));
   curve[i]=level;
 }
 const sorted=curve.slice().sort();
 const quiet=sorted[Math.floor(count*.12)],high=sorted[Math.floor(count*.88)];
 const floor=Math.min(quiet,.42),span=Math.max(.16,high-floor);
 for(let i=0;i<count;i++){
   const x=Math.min(1,Math.max(0,(curve[i]-floor)/span));
   curve[i]=x*x*(3-2*x);
 }
 return curve;
}
function quietness(t){
 if(!hasArt||!detailCurve)return 0;
 const i=Math.min(t*steps,detailCurve.length-1);
 const a=detailCurve[Math.floor(i)],b=detailCurve[Math.ceil(i)];
 return 1-(a+(b-a)*(i%1));
}
function detailLod(t){
 const soft=quietness(t);
 // Bound the coarsest level by cover size. Small artwork still reads.
 return soft*Math.max(0,Math.log2(coverSide/24))*value('detail')/100;
}
function sampleCover(t){
 // Clamp the finest mip available to every cover lookup, including
 // coordinate feedback. Distant surfaces retain their own antialiasing.
 gl.activeTexture(gl.TEXTURE0);
 gl.texParameterf(gl.TEXTURE_2D,gl.TEXTURE_MIN_LOD,detailLod(t));
}
