#version 300 es
precision highp float;
uniform vec2 res;
uniform float aspect,amount,chaos,seed,art,depth,unfold;
uniform float energy[6],pan[6],direction[6];
uniform int mode;
uniform sampler2D cover;
out vec4 color;
/*COLOUR*/
/*PROJECTOR*/

mat2 turn(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
vec2 polar(float a){return vec2(cos(a),sin(a));}
uniform highp sampler2DArray regions;
uniform vec4 voyage,chartA,chartB;
uniform float smoothing,explorePreserve,clarity;
float noise(vec2 p){vec3 a=fract(p.xyx*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
// The four coordinates describe distance travelled through the song,
// spectral balance, recent loudness and continuously evolving spectral motion.
uniform vec4 score;
// Three spectral shape coefficients and the integrated zoom distance.
uniform vec4 motif;
uniform float lens,agitation;
uniform vec2 bassLens; // projection mix and tangent of the half field of view
uniform vec4 funnel; // wall depth, travelling pressure, irregularity, relief
uniform float pressure[16];
uniform vec3 micro;
// Stereo width, spectral spread and the accumulated fine motion of the music.
uniform vec3 timbre;
uniform vec2 landmarks[6];
vec2 squareC(vec2 z){return vec2(z.x*z.x-z.y*z.y,2.*z.x*z.y);}
vec2 bend(vec2 z,float k){
  return z*(k/(k+dot(z,z)));
}
vec2 landmark(float x){
  float n=floor(x);
  int i=int(mod(n,6.));
  return mix(landmarks[i],landmarks[(i+1)%6],smoothstep(.42,1.,fract(x)));
}

// Moving through a landscape, a contour can become a hinge, or pull
// the surface sideways along a ridge. Work in a square screen metric
// before any log-polar mapping, including the structure-preserving path.
vec2 terrain(vec2 p,float layer,float age,vec4 chart,out float mass){
  float phase=seed*.61+.24*score.x+.4*timbre.z+.046*motif.w;
  float tilt=phase+3.4*motif.x-2.*motif.z+chart.z;
  vec2 axis=polar(tilt);
  vec2 side=vec2(-axis.y,axis.x);
  vec2 local=mode>=3?p-vec2(.5):p;
  vec2 q=turn(.39*sin(phase)+motif.y+chart.z)*local;
  q=.5+q*exp2(-.52-age*.85)+.13*polar(tilt*.61);
  // Follow the same landscape on a wider scale for protected features.
  mass=textureLod(regions,vec3(q,layer),6.2).r-.5;
  // Sample once for the mass of a fold, then follow that displacement
  // into smaller branches. The heights never become screen colours.
  float h=textureLod(regions,vec3(q,layer),4.3+1.6*clarity).r-.5;
  q+=axis*h*.23;
  vec2 d=vec2(.043,0.);
  float mid=textureLod(regions,vec3(q,layer),3.+2.3*clarity).r-.5;
  vec2 slope=vec2(textureLod(regions,vec3(q+d,layer),3.).r
                 -textureLod(regions,vec3(q-d,layer),3.).r,
                  textureLod(regions,vec3(q+d.yx,layer),3.).r
                 -textureLod(regions,vec3(q-d.yx,layer),3.).r);
  vec2 normal=slope/(.25+length(slope));
  vec2 along=vec2(-normal.y,normal.x);
  float grain=textureLod(regions,vec3(q+.052*along,layer),1.8+1.5*smoothing).r-.5;
  // Change the coordinate map itself. Ridges can act as hinges,
  // wind whole sheets of the cover, or split into two curved lobes.
  // Use broad relief for these moves so fine noise can't tear a fold.
  float ridge=mix(h,mass,.46+.32*smoothing);
  float seam=dot(local,axis);
  vec2 hinge=axis*(abs(seam+.83*h+.21*mid)-abs(seam))+side*.45*h;
  vec2 curl=turn(2.35*ridge)*local*exp2(.86*ridge)-local+side*.31*mid;
  vec2 lobes=turn(tilt+1.9*ridge)*bend(squareC(local),.41);
  vec2 fork=lobes*(1.55+1.25*ridge)+axis*.55*h+side*.25*mid;
  vec2 broad=mix(hinge,curl,smoothstep(-.85,-.06,chart.w));
  broad=mix(broad,fork,smoothstep(.04,.87,chart.w));
  vec2 drift=mix(normal,along,.5+.5*sin(tilt+5.*timbre.y));
  vec2 fine=(.14+.11*score.w)*drift+side*.086*grain;
  return broad+fine*(1.-.72*smoothing)*(1.-clarity)*(1.-clarity);
}
vec2 explore(vec2 p,out vec2 held){
  held=p;
  if(voyage.w<=0.||amount<=0.)return p;
  // The incoming map starts one scale behind the outgoing map. At a
  // handoff its age, magnification and position all continue unchanged.
  float age=voyage.z;
  float heightA,heightB;
  vec2 a=terrain(p,voyage.x,age,chartA,heightA);
  vec2 b=terrain(p,voyage.y,age-1.,chartB,heightB);
  float strength=voyage.w*amount*(.61+.56*chaos+.25*agitation)*(1.-.32*smoothing);
  // The next region opens along the relief of the two maps. Both ends
  // remain exact so recycling a texture layer cannot move the picture.
  float front=age+age*(1.-age)*.88*(heightB-heightA)*(1.-smoothing);
  float blend=smoothstep(.10,.90,front);
  vec2 shift=mix(a,b,blend);
  // A second preimage of the centre can open inside a ridge. Multiply
  // p by a complex reciprocal with a bounded core. Unlike a radial
  // ripple this moves whole branches together and leaves p=0 fixed.
  float phase=.52*timbre.z+.33*score.x+seed+.13*motif.w;
  float spin=phase*.67+4.*motif.z;
  vec2 pivot=(.64+.26*sin(phase+3.*motif.y))*polar(spin);
  if(mode>=3)pivot=abs(pivot);
  vec2 delta=p-pivot;
  vec2 quotient=vec2(dot(p,delta),p.y*delta.x-p.x*delta.y)
                /(.058+dot(delta,delta));
  float opening=.52+.43*sin(phase*.79+3.1*motif.x);
  vec2 branch=turn(spin+1.3+2.*shift.x)*quotient;
  vec2 warped=p+strength*(shift*smoothstep(0.,.39,length(p))
                          +opening*(.32+.25*shift.y)*branch);
  held=warped;
  if(explorePreserve>0.){
    // Let neighbouring points rotate and grow together. A wider core
    // carries the branch through the image without pinching it to a point.
    float h=mix(heightA,heightB,blend);
    vec2 arc=quotient*((.058+dot(delta,delta))/(.42+dot(delta,delta)));
    vec2 carry=turn(.46*h*strength)*p*exp2(.69*h*strength);
    carry+=strength*opening*.21*turn(spin+1.3+h)*arc;
    held=mix(warped,carry,1.-pow(1.-explorePreserve,3.));
  }
  return warped;
}

// Each point carries its own patch of the photograph into the next
// iteration. Fade the last step as the orbit exits to avoid escape bands.
vec2 graft(vec2 pos,vec2 origin,float size,float spin,float force,float style){
  vec2 z=turn(spin)*(pos-origin)/size;
  float mask=1.-smoothstep(.68,1.96,length(z));
  if(mask*force<.0001)return pos;
  vec2 start=z;
  float family=smoothstep(.22,.74,style);
  vec2 c=mix(vec2(-.756,.154)+.104*polar(spin*1.7+style*4.),
             z*1.19-vec2(.51,.0),family);
  z*=1.-.9*family;
  vec2 surface=z;
  float weight=1.;
  for(int j=0;j<20;j++){
    float n=float(j);
    float gate=1.-smoothstep(2.1,4.0,dot(z,z));
    weight*=gate*smoothstep(n-1.,n+1.,depth*2.7+1.);
    if(weight<.002)break;
    // Moving continuously from quadratic lobes to asymmetric creases.
    vec2 fold=mix(z,vec2(abs(z.x),z.y),smoothstep(.88,1.,style)*.94);
    z=squareC(fold)+c+.009*vec2(pan[j%6],energy[j%6]);
    surface=mix(surface,z,weight*.73);
    weight*=.994;
  }
  return mix(pos,origin+size*turn(-spin)*mix(1.38*bend(surface,2.),start,.18),mask*force);
}

// Source-less tracks get a geological cross-section. Uneven strata are
// traced in the same warped coordinates as a photograph.
float relief(vec2 p){
  float h=0., gain=.52;
  for(int i=0;i<6;i++){
    h+=gain*sin(p.x+sin(p.y))*cos(p.y+.6*sin(p.x));
    p=mat2(1.71,1.21,-1.21,1.71)*p+vec2(4.7,1.9);
    gain*=.53;
  }
  return h;
}
vec3 strata(vec2 p){
  p=turn(seed*.34)*p*1.78+polar(seed)*2.;
  vec2 slope=vec2(relief(p),relief(p.yx+3.1));
  float h=relief(p+slope*.97)+.46*slope.x;
  vec3 abyss=vec3(.014,.028,.075), jade=vec3(.032,.44,.49);
  vec3 amber=vec3(.99,.48,.21),pearl=vec3(1.,.91,.73);
  vec3 rock=mix(abyss,jade,smoothstep(-.44,.05,h));
  rock=mix(rock,abyss,smoothstep(.03,.24,h));
  rock=mix(rock,amber,smoothstep(.19,.42,h));
  rock=mix(rock,pearl,smoothstep(.42,.67,h));
  float lines=sin(93.*h);
  float aa=1.-smoothstep(.007,.036,fwidth(h));
  rock*=.78+.22*sin(h*23.)+.12*aa*lines;
  rock+=pearl*(.056/(.056+abs(h+.06)*7.)+.22*aa*pow(max(0.,lines),11.));
  return rock+.034*(noise(gl_FragCoord.xy)-.5);
}

// Short attacks travel along the fine contours of the actual image.
// The neighbours stay close to the source point, independent of zoom.
vec2 detailWarp(vec2 uv){
  vec2 stepUV=.008*vec2(1./max(aspect,1.),min(aspect,1.));
  float lod=max(0.,log2(float(textureSize(cover,0).x))-7.5);
  vec2 dx=vec2(stepUV.x,0.),dy=vec2(0.,stepUV.y);
  vec2 centre=guideUV(uv);
  vec3 x=textureLod(cover,centre+dx,lod).rgb-textureLod(cover,centre-dx,lod).rgb;
  vec3 y=textureLod(cover,centre+dy,lod).rgb-textureLod(cover,centre-dy,lod).rgb;
  vec2 slope=vec2(dot(x,vec3(.3,.55,.15)),dot(y,vec3(.3,.55,.15)));
  vec2 normal=slope/(.13+length(slope));
  vec2 tangential=vec2(-normal.y,normal.x);
  float crease=sin(104.*uv.x+83.*uv.y+3.*length(slope));
  vec2 flow=normal*(1.55*micro.x+.76*micro.z*crease)+tangential*micro.y;
  if(art<.5)flow=sin(uv.yx*62.+seed)*vec2(micro.x+micro.y,micro.z+micro.y);
  return uv+stepUV*amount*flow*(1.-.9*clarity);
}

uniform float preserve;

// Draw two waves in complex log coordinates. Their opposite winding and
// unequal periods produce moving branch points. Locally these maps rotate
// and scale a feature together, without having to label or track it.
vec2 protect(vec2 uv,vec2 p){
  float extra=explorePreserve*voyage.w*amount;
  if(preserve<=0.&&extra<=0.)return uv;
  float keep=preserve+(1.-preserve)*extra;
  vec2 metric=vec2(aspect,1.)/min(aspect,1.);
  float phase=seed*.71+float(mode)*1.83+score.x*.21;
  float winding=timbre.z;
  float shape=phase+.81*winding+2.7*motif.y;
  vec2 focusUV=.5+.145*landmark(.25*shape+seed)*art;
  vec2 flow;
  if(mode<3){
    // No angular seam in the full-frame methods. Carry broad motions
    // through the original plane as the smaller vortices move inside it.
    vec2 z=turn(.46*sin(shape))*p*exp2(.51*sin(phase+winding)-.36*lens);
    flow=z+.46*turn(shape)*bend(squareC(z),.42);
  }else{
    float radius=max(length(p),.00001);
    // Different families wind at different pitches. Their ratio stays
    // constant within a track so changing notes cannot jump the zoom.
    float pitch=mode==4?1.:mode==5?1.39:mode==6?.84:mode==7?.72:mode>=8?1.18:.93;
    float x=(log(radius)-.693147*(score.x*.235+motif.w)-.45*lens)*pitch;
    float y=(atan(p.y,p.x)-.785398)*pitch;
    vec2 a=polar(1.58*x+phase)*exp(-1.58*y);
    vec2 b=polar(-2.29*x+.62*winding-phase*.39-1.6)*exp(2.29*y);
    float balance=.5+.14*sin(shape*.77+3.*timbre.x);
    flow=mix(.49*a,.29*b,balance);
    flow+=.073*polar(shape*.54+.49*x)*exp(-.49*y);
    flow*=.97+.39*cos(.71*shape)+.46*timbre.y;

    // Fold the outer reaches back into the cover. Circle inversion is
    // continuous at its rim and preserves local angles on either side.
    float turnBy=shape*.39+motif.z;
    for(int i=0;i<6;i++){
      if(float(i)>=depth)break;
      float n=float(i);
      vec2 pivot=(.13+.095*chaos)*polar(turnBy+n*2.4+.22*pan[i]);
      vec2 d=flow-pivot;
      float rim=.94-.049*n+.14*sin(n+shape)+.12*keep-.24*agitation-.09*energy[i];
      float contraction=min(1.,rim*rim/max(.0001,dot(d,d)));
      flow=pivot+d*contraction;
    }
  }
  vec2 ref=focusUV+flow/metric;
  float detail=textureLod(structure,1.-abs(mod(ref,2.)-1.),0.).r*art;
  float fidelity=smoothstep(.0,.86,keep+.54*keep*detail);
  // Keep the native folds where the waves pull apart. No fixed radius,
  // pass counter or screen-space mask controls which details survive.
  float strain=smoothstep(.32,.83,length(flow)+.13*score.w-.10*detail);
  if(mode<3)strain=max(strain,.32+.33*score.w);
  float weight=fidelity*(1.-strain*(.88-.45*keep)*(1.-extra*detail));
  vec2 folded=art>.5 ? 1.-abs(mod(uv,2.)-1.) : uv;
  return mix(folded,ref,weight);
}

// A fold can cross either mirror axis. A broad stereo image opens the
// angle while a dense, shifting spectrum makes new reflections grow.
uniform vec2 wake[16];
vec2 refractFan(vec2 p){
  if(preserve<=0.)return p;
  float r=max(length(p),.00001);
  float a=atan(p.y,p.x)-.785398;
  float drift=.33*score.x+.86*timbre.z+seed+motif.x*4.;
  float twist=.28*sin(drift)+.22*sin(.61*drift+log(r)*1.24-.38*motif.w);
  float span=.98+.31*sin(drift*.81)+.38*agitation+.64*timbre.y-.36*timbre.x;
  // Sound reaches the centre first. Read its recent history along
  // curved fronts so successive attacks can coexist in a single frame.
  float delay=clamp(r*(6.8+1.3*sin(3.*a+drift)),0.,15.);
  int k=min(14,int(delay));
  vec2 pulse=mix(wake[k],wake[k+1],delay-float(k));
  float response=amount*chaos*smoothstep(0.,.45,preserve)*(1.-.6*preserve);
  r*=exp2(-.32*response*pulse.x);
  float fan=a*max(.48,span)+twist+.24*lens+.046*micro.y
            +.46*response*pulse.y*cos(4.*a+drift);
  float angle=mix(a,fan,smoothstep(0.,.58,preserve)*(1.-.67*preserve)*amount)+.785398;
  return r*abs(polar(angle));
}

vec3 scene(vec2 source,vec3 original,vec2 view){
  vec2 scale=vec2(aspect,1.);
  vec2 p=source*scale;
  float a=score.x;
  float t=a*.177+seed*3.79;
  float change=score.w;
  float drive=amount*(.54+.34*score.z+.12*chaos);
  float surge=amount*change;
  float wander=a*.095+seed*1.31;
  vec2 root=landmark(wander)*scale;
  vec2 other=landmark(wander+2.42)*scale;
  float style=.5+.5*sin(t*.71+score.y*3.);
  float unit=min(aspect,1.);
  // Extend the edges as curved continuations of the scene. The central
  // subject keeps its proportions even in a widescreen window.
  vec2 extra=max(abs(source)-.78,vec2(0.));
  p-=sign(source)*scale*extra*extra/(.52+extra)*amount*.72;
  vec2 uv=source*.5+.5;
  float lod=max(0.,log2(float(textureSize(cover,0).x))-5.);
  vec3 pigment=textureLod(cover,guideUV(uv),lod).rgb*art;
  vec2 vein=vec2(pigment.r-pigment.g,pigment.g-pigment.b);
  vec2 wind=polar(t*.54+score.y*2.);
  p+=unit*drive*(.051*wind+.062*vein+.03*sin(p.yx*3.+wind*4.));
  // Localised vortices with unequal scales and independent trajectories.
  for(int j=0;j<6;j++){
    float i=float(j);
    float phase=t*(.51+.16*i)+i*4.24;
    vec2 pivot=landmark(wander+i)*scale+.21*unit*polar(phase);
    vec2 q=(p-pivot)/unit;
    float radius=.13+.22*(.5+.5*sin(phase*.73+seed));
    float pull=radius*radius/(radius*radius+dot(q,q));
    float torque=sin(phase)+.28*direction[j]+.23*pan[j];
    float weight=(drive+surge*.21)*smoothstep(i-1.,i+1.,depth);
    float angle=weight*pull*torque*(mode==1?3.18:1.12);
    vec2 curl=turn(angle)*q;
    p+=unit*(curl-q+weight*pull*(.265+.41*energy[j])*turn(phase)*vec2(q.x,-q.y));
  }
  // An inversion moves along the line between two pieces of the image.
  // Nested copies appear inside the fold when a new texture comes in.
  vec2 pole=mix(other,root,.31+.24*sin(t*.77));
  float reach=.21+.15*style+.16*change;
  float impulse=(mode==2?drive:surge*style)*(1.-.6*clarity);
  vec2 v=(p-pole)/(unit*reach);
  for(int i=0;i<6;i++){
    float n=float(i);
    float w=(1.-smoothstep(.55,1.38,length(v)))*smoothstep(n-.5,n+.5,depth);
    vec2 inverted=turn(.78+.46*sin(t*.67)+n*.26)*bend(v, .17)*5.7;
    vec2 child=inverted+.43*polar(t*.55+2.4*n);
    v=mix(v,child,impulse*w);
  }
  p=pole+v*unit*reach;

  vec2 locus=root+unit*.19*polar(t*.91);
  float width=unit*(.29+.065*style+.22*change+.06*score.z);
  float strength=mode==0?.93:mode==1?.35:.51;
  p=graft(p,locus,width,t*.64+chaos,min(1.,strength*drive+.62*surge),style);
  p=graft(p,other,width*.66,-t*.47,min(1.,.28*drive+.88*surge),1.-style);
  // Portals borrow remote details instead of repeating the same motif.
  float gate=surge*(1.-style);
  if(mode==2)gate=max(gate,drive);
  vec2 hole=(p-other)/(unit*(.16+.26*change));
  for(int j=0;j<5;j++){
    float n=float(j);
    float opening=1.-smoothstep(.59,1.,length(hole));
    vec2 destination=landmark(wander+3.27+n)*scale;
    hole=turn(.39*t+n)*hole*2.08+.31*polar(n*3.+t);
    vec2 fragment=destination+unit*.29*hole;
    p=mix(p,fragment,opening*gate*smoothstep(n,n+1.,depth)*exp2(-clarity*n));
  }
  // In a narrow band of the score a chain of smaller worlds grows
  // between the two landmarks. Three unequal inversions generate the
  // descendants. Crossing a circle is continuous at its boundary.
  float colony=surge*smoothstep(.24,.83,style);
  if(mode==2)colony=max(colony,drive*.84);
  vec2 cradle=mix(root,other,.53)+unit*.14*polar(t);
  float span=unit*(.23+.31*change);
  vec2 cell=turn(t*.43)*(p-cradle)/span;
  float zone=1.-smoothstep(.88,1.3,length(cell));
  if(zone*colony>.001){
    for(int j=0;j<12;j++){
      int k=j%3;
      vec2 home=k==0?vec2(-.46,.06):k==1?vec2(.4,.33):vec2(.19,-.44);
      float radius=k==0?.58:k==1?.49:.43;
      home+=.08*polar(t+float(k)*2.);
      vec2 arm=cell-home;
      float factor=max(1.,radius*radius/max(.008,dot(arm,arm)));
      cell+=arm*(min(factor,9.)-1.)*smoothstep(float(j),float(j+1),2.*depth);
    }
    vec2 samplePoint=cradle+span*turn(-t*.43)*cell;
    p=mix(p,samplePoint,zone*colony*(1.-.8*clarity));
  }
  vec2 coord=p/scale*.5+.5;
  coord=detailWarp(protect(coord,view));
  if(art<.5)return strata((coord-.5)*scale*2.);
  vec3 photo;
  if(projectCover()){
    vec2 screen=(2.*gl_FragCoord.xy-res)/min(res.x,res.y);
    vec4 wall=texelFetch(walls,ivec2(gl_FragCoord.xy),0);
    float width=foldWidth(dFdx(coord),dFdy(coord));
    vec2 uv=wallUV(1.-abs(mod(coord,2.)-1.),framed(screen),wall,width);
    photo=sampleWall(uv,width);
  }else photo=texture(cover,pigmentUV(coord)).rgb;
  // Shade only the outer continuations. All colour inside is source colour.
  float border=max(abs(source.x),abs(source.y));
  float edge=smoothstep(.96,1.69,border);
  photo*=1.-edge*.48;
  return mix(original,photo,smoothstep(0.,.17,amount));
}

// Inner Fold renders just the top right quadrant. The camera moves through
// nested image coordinates. Integer scale changes must not restart the fold.
vec3 field(vec2 uv,float lod){
  // Read broader cover shapes for steering. The final colour sample
  // still uses the original artwork at full resolution.
  if(art>.5)return textureLod(cover,guideUV(uv),lod+1.6*clarity).rgb;
  vec2 p=uv*3.;
  return .5+.5*sin(p.x*vec3(3.,1.,2.)+sin(p.y*vec3(2.,4.,1.))+seed);
}
float grey(vec3 c){return dot(c,vec3(.27,.59,.14));}
// Alternate coordinate systems share the lens and playback clock. Each
// level reads the cover again before choosing the following coordinates.
vec2 pathUV(float arc,float z,float phase,float lod,vec2 metric){
  float drive=amount*(.54+.34*score.w+.19*agitation+.25*chaos);
  vec2 uv=vec2(.5);
  float carry=1.;
  if(mode==4){
    // Helix. Wrap log radius and angle onto a ribbon that winds through
    // the picture. The smaller coils turn by the golden angle.
    float w=2.4*z+arc*2.+phase;
    float a=arc*2.7-.85*z+phase*.28;
    uv+=polar(a)*(.34+.23*cos(w))/metric;
    for(int i=0;i<6;i++){
      if(float(i)>=depth)break;
      vec3 ink=field(uv,max(0.,lod-4.-float(i)));
      float v=grey(ink)-.38;
      a+=2.399963+v*1.6+pan[i]*.32;
      w=w*1.5+v+energy[i]*.33;
      uv+=carry*drive*polar(a+w*.34)*(.16*cos(w)+.23*v)/metric;
      carry*=.618034*(1.-.84*clarity);
    }
  }else if(mode==5){
    // Prism. Fold each third back into its parent. Reflect along the
    // diagonal as well, building a continuous triangular tessellation.
    vec2 cell=turn(.21*phase)*vec2(z*.61,arc*1.55)+.07*phase;
    uv+=.16*polar(phase);
    for(int i=0;i<6;i++){
      if(float(i)>=depth)break;
      vec2 tri=1.-abs(mod(cell,2.)-1.);
      if(tri.x+tri.y>1.)tri=1.-tri.yx;
      vec3 ink=field(uv+(tri-.33)/metric,max(0.,lod-4.-float(i)));
      float hinge=(grey(ink)-.4)*drive*.31;
      uv+=carry*turn(.24*direction[i]+hinge)*((tri-.33)*.96)/metric;
      cell=3.*tri+vec2(.19*pan[i],.13*energy[i])+hinge*.25;
      carry*=(.245+.065*chaos)*(1.-.84*clarity);
    }
  }else if(mode==6){
    // Gravity Well. Invert the inside of a chain of circles. Points on
    // each boundary remain fixed, while the interior revisits the cover.
    vec2 q=vec2(.54*z,arc*.81)+.21*polar(phase);
    vec2 origin=landmark(seed+phase*.15)*.21;
    for(int i=0;i<6;i++){
      if(float(i)>=depth)break;
      vec2 tile=1.-abs(mod(q+1.,4.)-2.);
      vec3 ink=field(.5+tile*.46,lod-4.-float(i)*.45);
      vec2 pivot=.26*polar(phase*.42+float(i)*2.1+pan[i]);
      vec2 d=tile-pivot;
      float radius=.59+drive*(.35*(grey(ink)-.28)+.09*energy[i]);
      float magnify=clamp(radius*radius/max(.02,dot(d,d)),1.,6.);
      vec2 inversion=pivot+d*magnify;
      uv+=carry*.42*turn(.38*phase)*inversion/metric;
      q=turn(.72+.18*direction[i])*inversion*1.48;
      carry*=.48*(1.-.84*clarity);
    }
    uv+=origin;
  }else{
    // Silk Loom. Integrate along the cover's own contours, with two
    // strands pulled in opposite directions at successively smaller scales.
    vec2 thread=vec2(.46*sin(z*1.33+phase*.25),.5*cos(arc*2.+.48*z));
    uv+=turn(.19*phase)*thread/metric;
    for(int i=0;i<6;i++){
      if(float(i)>=depth)break;
      float n=float(i);
      float mip=max(0.,lod-3.45-n*.8);
      vec2 stepUV=exp2(-3.45-n*.8)/metric;
      vec2 dx=vec2(stepUV.x,0.),dy=vec2(0.,stepUV.y);
      vec2 slope=vec2(grey(field(uv+dx,mip)-field(uv-dx,mip)),
                      grey(field(uv+dy,mip)-field(uv-dy,mip)));
      vec2 stream=vec2(-slope.y,slope.x)/(.28+length(slope));
      float side=mod(n,2.)*2.-1.;
      float knot=sin(phase+n*.77+dot(thread,vec2(6.,-4.))+pan[i]);
      uv+=drive*carry*side*(.31*stream+.083*knot*polar(n+phase))/metric;
      thread+=stream*.25;
      carry*=.61*(1.-.84*clarity);
    }
  }
  return uv;
}

uniform highp sampler2DArray cache;
uniform vec2 focus;
float heightAt(vec2 uv,float mip){
  return textureLod(cache,vec3(uv,float(mode-8)),mip).r;
}

// Integrate a series of nested coordinate maps through a measured field.
// The orbit starting each layer also steers the corresponding Rust grain.
vec2 cachedUV(vec2 q,float phase,float layer,float power,float lod,vec2 metric){
  vec2 origin=mix(focus,mix(chartA.xy,chartB.xy,smoothstep(.1,.9,voyage.z)),voyage.w);
  vec2 basis=turn(.21*phase+.41*layer)*(q-.44);
  vec2 uv=.5+basis/metric;
  vec2 site=turn(.17*phase+.34*layer)*(q-.4);
  // Follow the topology of each field before adding finer displacements.
  float a=atan(q.y,q.x);
  float r=length(q);
  if(mode==8){
    site=turn(.17*phase)*((q-.47)*.76);
    uv=.5+(.7*basis+.19*polar(a+phase))/metric;
  }else if(mode==9){
    site=vec2(q.x-.47,.53-q.y)*.86;
    uv=.5+vec2(.72*basis.x,.86*basis.y+.18*sin(5.*q.x+phase))/metric;
  }else if(mode==10){
    site=turn(phase*.1)*vec2(.51*(q.x+q.y-.8),.64*(q.y-q.x));
    uv=.5+turn(.33*phase)*vec2(.45*cos(4.*r+phase),.39*sin(a*3.+phase))/metric;
  }else if(mode==11){
    site*=.78;
    uv=.5+turn(.48*phase+2.6*r)*basis*.83/metric;
  }else if(mode==12){
    site=turn(phase*.22)*(q-.31)*.68;
    uv=.5+(.35*basis+.31*polar(3.*a+phase))/metric;
  }else{
    site*=.67;
    uv=.5+polar(2.*a+phase-.85*log2(r))*(.29+.21*cos(4.*r+.7*phase))/metric;
  }
  float strength=power;
  for(int j=0;j<6;j++){
    if(float(j)>=depth)break;
    float n=float(j);
    float angle=phase+n*2.4;
    vec2 anchor=origin+.31*pow(.75,n)*polar(angle);
    vec3 ink=field(uv,lod-4.-n*.73);
    vec2 pigment=vec2(ink.r-ink.g,grey(ink)-.38);
    vec2 point=mix(origin,anchor,.56)+site+.032*pigment;
    float mip=(mode==12||mode==13||mode==10?2.45:1.55)+.18*n+2.6*clarity;
    vec2 d=vec2(.006+.009*exp2(-n),0.);
    float h=heightAt(point,mip);
    vec2 gradient=vec2(heightAt(point+d,mip)-heightAt(point-d,mip),
                       heightAt(point+d.yx,mip)-heightAt(point-d.yx,mip));
    float orbit=heightAt(anchor,0.);
    vec2 normal=gradient/(.21+length(gradient));
    vec2 tangent=vec2(-normal.y,normal.x);
    vec2 shift;
    if(mode==8){
      // Mandelbrot: escape bands fold back into the original picture.
      shift=.77*(h-.32)*polar(angle+2.6*h)+.09*tangent;
    }else if(mode==9){
      // Burning Ship: a folded horizon, pulled upward by escape time.
      shift=vec2(.26*abs(normal.x)-.06,.59*(h-.32)+.16*normal.y);
    }else if(mode==10){
      // Lyapunov: stretch across the boundary between order and chaos.
      shift=turn(.5*angle)*vec2(.5-h,.19*sin(h*8.+angle))+.08*normal;
    }else if(mode==11){
      // Nebulabrot: move along the paths of high orbit density.
      shift=.17*tangent+(h-.48)*.55*polar(angle+2.*h);
    }else if(mode==12){
      // DLA: branches form ridges whose age bends the colour contours.
      shift=.12*normal+.29*h*polar(angle+.6*direction[j]);
    }else{
      // Flame: let the accumulated particle paths wind the picture.
      shift=.08*tangent+.19*polar(5.*h+angle)*h;
    }
    uv+=strength*(.77+.38*energy[j])*shift/metric;
    site=turn(.29+orbit*.92+pan[j]*.17)*(site*1.72+.35*shift);
    strength*=(.34+.09*chaos)*(1.-.84*clarity);
  }
  return uv;
}

vec4 innerFold(vec2 p,vec2 held){
  float travel=score.x*.235;
  float zoom=(travel+motif.w)*.5;
  float level=floor(zoom);
  float unit=min(aspect,1.);
  vec2 metric=vec2(aspect,1.)/unit;
  float lod=log2(float(textureSize(cover,0).x));
  float rush=agitation*amount;
  float power=amount*(.63+.29*score.z+.36*score.w)+.13*rush;
  float phase=seed*.71+travel*.42;
  // Spectral motion bends the whole zoom path. Its centre never
  // translates. Read the photograph along the current viewing angle to
  // decide which rays stretch or curl, even on almost monochrome covers.
  float radius=max(length(p),.00001);
  vec2 ray=p/radius;
  float theta=atan(ray.y,ray.x);
  float surge=score.w*amount;
  // Similar passages recover the same curvature and angular folds
  // while the camera keeps moving through different image scales.
  float signatureAngle=6.*motif.x-4.*motif.y+4.*motif.z+seed*.29;
  float mood=sin(signatureAngle*1.72+score.y*4.);
  vec3 core=field(.5+turn(signatureAngle*.6)*ray*.39,lod-4.2);
  float pigmentAngle=core.r-core.b+grey(core)-.4;
  float tension=(1.1+chaos)*surge*(1.-.55*clarity);
  // A wider lens samples farther out at the frame edges. An inward
  // magnification at the optical axis keeps the subject advancing.
  float rimDistance=radius*.70710678;
  float perspective=lens*amount*mix(-.78,1.08,smoothstep(.04,.96,rimDistance));
  float tube=log2(radius)+perspective;
  float twist=(.32+.42*mood)*tube+.62*sin(3.*theta+signatureAngle);
  float arc=theta+tension*(twist+.79*pigmentAngle);
  float squeeze=.51*sin(theta*4.+signatureAngle)+.27*cos(2.*theta+signatureAngle*2.);
  float stretch=tension*(squeeze+.35*pigmentAngle);
  // Successive folds shear in opposite directions as motion accumulates.
  // The lens and the axis of symmetry stay stable.
  float stream=.68*motif.w+signatureAngle;
  float shear=sin(4.*theta+stream+.85*tube+2.*pigmentAngle);
  arc+=rush*(.63*shear+.34*sin(2.*theta-stream));
  stretch+=.38*rush*cos(6.*theta-1.3*tube+stream);
  vec2 uv;
  if(mode>3 && mode<8){
    float distortion=mode==5?.035:mode==6?.18:.48;
    float z=tube-2.*zoom+stretch*distortion;
    uv=pathUV(mix(theta,arc,distortion),z,phase,lod,metric);
  }else{
    // Start far enough out that scale rollover only removes an identity step.
    float warp=mode>=8?.34:1.;
    vec2 q=polar(mix(theta,arc,warp))*radius*exp2(perspective+warp*stretch-2.*fract(zoom)-8.);
    float left=1.;
    vec2 address=vec2(0.);
    for(int j=0;j<13;j++){
      float generation=level+float(j)-4.;
      float angle=phase+generation*1.831;
      vec2 dir=polar(angle);
      float r=length(q);
      // Turn the entire source footprint as we descend, so new generations
      // can bring the opposite edge of the artwork back through the centre.
      float turnAngle=.37*generation+.36*sin(angle)+.11*phase;
      vec2 candidate=turn(turnAngle)*(q-.47)/metric+.5;
      vec3 guide=field(candidate,lod-4.);
      float key=grey(guide)-.45;
      float rim=.35+.05*dir.x+power*(.21*key+.08*(guide.r-guide.b));
      rim=clamp(rim,.17,.62);
      float stop=smoothstep(rim*.61,rim*1.38,r);
      vec2 warp=vec2(guide.r-guide.g,guide.b-guide.g);
      vec2 dst=candidate+(.089*dir+.11*warp)*power;
      vec2 feature=.5+.5*landmark(generation+.15*seed);
      dst=mix(dst,feature,.17*power);
      if(mode>=8 && stop>0.)dst=cachedUV(q,phase,generation,power,lod,metric);
      address+=left*stop*dst;
      left*=1.-stop;
      if(left<.00001)break;
      float influence=smoothstep(.115,.28,r)*power;
      q=4.*turn(influence*(key+.27*dir.y))*q*(1.+influence*.48*warp);
    }
    uv=address+left*.5;

    // Carry information down from coarse masses to fine edges. A child
    // always reads from the coordinates its parent found in the picture.
    float carry=1.;
    for(int i=0;i<6;i++){
      if(float(i)>=depth)break;
      float n=float(i);
      float mip=max(0.,lod-3.1-n*.68);
      float stepSize=exp2(-3.1-n*.68);
      vec2 dx=vec2(stepSize,0.)/metric;
      vec2 dy=vec2(0.,stepSize)/metric;
      vec3 pigment=field(uv,mip);
      vec2 slope=vec2(grey(field(uv+dx,mip)-field(uv-dx,mip)),
                      grey(field(uv+dy,mip)-field(uv-dy,mip)));
      float value=grey(pigment)-.42;
      vec2 hue=pigment.rb-pigment.gg;
      float spin=phase*.58+n*2.39+pan[i]*.32+direction[i]*.21;
      float weight=power*carry*(.75+chaos*.44+energy[i]*.8)*(mode>=8?.24:1.);
      vec2 flow=turn(spin)*(.28*slope+.145*hue+.18*vec2(value,-value));
      uv+=weight*flow/metric;
      carry*=(.62+.14*score.w)*(1.-.84*clarity);
    }
  }
  uv=detailWarp(protect(uv,held));
  if(art<.5)return vec4(strata((uv-.5)*metric*2.),1.);
  if(unfold>=1.&&!projectCover())return vec4(texture(cover,pigmentUV(uv)).rgb,1.);
  uv=1.-abs(mod(uv,2.)-1.);
  if(projectCover()&&mirrorProjection()){
    vec2 view=(gl_FragCoord.xy-fract(res))/min(res.x,res.y);
    vec4 wall=texelFetch(walls,ivec2(gl_FragCoord.xy),0);
    float width=foldWidth(dFdx(uv),dFdy(uv));
    uv=wallUV(uv,abs(framed(view)),wall,width);
    // Grade before reflection so black-and-white edge derivatives use
    // identical neighbours on both sides, even on odd-sized viewports.
    if(unfold>=1.)return vec4(finishColour(sampleWall(uv,width)*wallLight(wall)),1.);
    uv=1.-abs(mod(uv,2.)-1.);
  }
  // During the opening or for a single projection, pass two 16-bit
  // coordinates in RGBA8 to the full-frame reflection pass.
  vec2 encoded=floor(uv*65535.+.5);
  return vec4(floor(encoded/256.),mod(encoded,256.))/255.;
}

// Cast a perspective ray through each pixel onto a spherical panorama.
// The fractal spans 30 degrees per unit of arc. Near the centre a pixel
// crosses a large angle, while the same angular detail fills many more
// pixels at the edges. Apply before sampling so offscreen folds are real.
vec2 projectView(vec2 p,float radiusScale){
  if(bassLens.x<=0.)return p;
  float radius=length(p)*radiusScale;
  if(radius==0.)return p;
  float angle=atan(radius*bassLens.y);
  return p*mix(1.,angle/(radians(30.)*radius),bassLens.x);
}

// Trace the sheet along a broad contour of the active field. Reading
// along rays keeps neighbouring points on a wall together as it bends.
float wallHeight(vec2 ray,float phase){
  vec2 q=.5+.16*polar(phase*.63)+.32*turn(phase)*ray;
  float layer=mode>=8?float(mode-8):mod(seed+float(mode),6.);
  float h=textureLod(cache,vec3(q,layer),5.65).r;
  if(voyage.w>0.){
    float a=textureLod(regions,vec3(q,voyage.x),5.).r;
    float b=textureLod(regions,vec3(q,voyage.y),5.).r;
    h=mix(h,mix(a,b,smoothstep(.1,.9,voyage.z)),voyage.w);
  }
  return (h-.5)/(.24+abs(h-.5));
}

// Inverse projection of a sheet falling down a throat. At full depth
// the apparent radius r samples sqrt(r*r + lip*lip) on the sheet.
// So the outside barely moves while a narrow band of the cover stretches
// down the wall. A rounded core leaves a view into the next generation.
vec2 funnelView(vec2 p,float radiusScale,out float light){
  light=1.;
  if(funnel.x<=0.&&funnel.y<=0.)return p;
  float r=length(p)*radiusScale;
  vec2 ray=p*radiusScale/max(r,.00001);
  float phase=seed+.13*score.x+.16*timbre.z+.071*motif.w;
  float rough=funnel.z;
  float ridge=rough>0.?wallHeight(ray,phase):0.;
  float lip=.81*exp2(rough*(.66*ridge+.26*dot(ray,polar(phase))));
  float u=r/lip;
  // Round off the singular stretch at the throat. Preserve a travelling
  // outer lip while making room for the original inner generations.
  float flatness=viewLens.w;
  float core=.014+1.6*flatness*flatness;
  float wall=1./(1.+u*u+core-.014);
  // The outside feels the newest samples. A wave reaches the centre
  // last, with the path length following each indentation in the lip.
  float delay=15.*(1.-smoothstep(0.,1.62,u));
  int i=min(14,int(delay));
  float pulse=mix(pressure[i],pressure[i+1],delay-float(i))*funnel.y;
  float slopeWeight=1.-flatness*(1.-.26*smoothstep(.15,1.4,u));
  pulse*=slopeWeight;
  float load=funnel.x*slopeWeight+.38*pulse;
  float sag=1.-exp2(-3.4*load);
  float stretch=.5*sag*log2(1.+1./(core+u*u))+.42*pulse*wall;
  float curl=rough*stretch*(.51*sin(phase+2.*motif.y)+.65*ridge);
  // Calculate the normal in screen units before any mirror folds.
  // Only final colour can be lit. The opening can contain packed UVs.
  if(funnel.w>0.&&(unfold>=1.||art<.5||mode<3)){
    float z=sag*wall+.44*pulse;
    vec2 slope=vec2(dFdx(z),dFdy(z))*min(res.x,res.y)/radiusScale;
    vec3 normal=normalize(vec3(slope*2.6,1.));
    float rim=(1.-normal.z)*(.71+.36*dot(normal.xy,polar(phase)));
    light+=funnel.w*(rim*(1.-wall*wall)-sag*wall*wall*wall);
  }
  vec2 sheet=turn(curl)*p*exp2(stretch);
  return mode>=3?abs(sheet):sheet;
}

vec2 cameraView(vec2 p,float radiusScale,out float light){
  p=framed(p*radiusScale)/radiusScale;
  if(mode>=3)p=abs(p);
  if(projector.x<=0.)return projectView(funnelView(p,radiusScale,light),radiusScale);
  light=1.;
  vec4 wall=texelFetch(walls,ivec2(gl_FragCoord.xy),0);
  vec3 dir=normalize(vec3(p*radiusScale*projector.z,1.));
  vec3 point=dir*rayDistance(wall);
  vec2 material=turn(.12*point.z+.10*(wall.b-.5))*point.xy*(.85+.11*sin(point.z*1.6));
  if(mode>=3)material=abs(material);
  float openCore=viewLens.w*(1.-smoothstep(.15,1.6,length(p)*radiusScale));
  return mix(projectView(p,radiusScale),material/radiusScale,projector.x*(1.-openCore));
}

void main(){
 vec2 held;
 float light;
 if(mode>=3){
   // The centre pixel of an odd dimension lies directly on its mirror.
   vec2 p=(gl_FragCoord.xy-fract(res))/min(res.x,res.y);
   p=explore(cameraView(p,1.,light),held);
   p=refractFan(max(abs(p),vec2(.000001)));
   held=explorePreserve*voyage.w>0.?refractFan(max(abs(held),vec2(.000001))):p;
   color=innerFold(p,held);
   color.rgb*=light;
   return;
 }
 vec2 view=(gl_FragCoord.xy-.5*res)/min(res.x,res.y);
 vec2 fit=2.*min(res.x,res.y)*max(aspect/res.x,1./res.y)/vec2(aspect,1.);
 vec2 originalUV=view*fit;
 vec3 original=texture(cover,originalUV*.5+.5).rgb;
 original*=1.-smoothstep(1.,1.005,max(abs(originalUV.x),abs(originalUV.y)));
 vec2 p=explore(cameraView(view,2.,light),held);
 vec3 rgb=scene(p*fit,original,held)*light;
 if(projector.x>0.)rgb*=wallLight(texelFetch(walls,ivec2(gl_FragCoord.xy),0));
 color=vec4(finishColour(rgb),1.);
}
