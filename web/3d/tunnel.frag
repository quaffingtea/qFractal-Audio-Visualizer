#version 300 es
precision highp float;
/*LENS*/
uniform highp sampler3D volume,nextVolume;
uniform vec4 nextChamber;
uniform float crossing;
uniform sampler2D cover;
uniform vec2 res;
uniform vec4 flight;    // position, winding, slope, twist
uniform vec4 chamber;   // radius, size, spacing, sector half-angle
uniform vec4 motion;    // compression, pressure, vibration, sparkle
uniform vec4 pose;      // two object-space rotations as cos/sin pairs
uniform vec4 printMap;  // image aspect, size, preserve, artwork present
uniform float relief,pressure[16];
out vec4 color;
/*COLOUR*/

mat2 turn(vec2 cs){return mat2(cs.x,cs.y,-cs.y,cs.x);}
mat2 rotate(float a){return turn(vec2(cos(a),sin(a)));}

// Each solid keeps its own repeat spacing and mirror planes. As one
// retreats through the lining, the next rises out of it. Both solids
// compete for the same ray, including during normal and occlusion probes.
float solid(highp sampler3D shape,vec4 layoutInfo,vec2 p,float z,float radial,
            float compression,float dilation,float retreat,out vec3 q,out vec4 backing){
  float size=layoutInfo.y*dilation;
  float radius=max(layoutInfo.x+compression,size*1.34+.23);
  float shell=radius-radial;
  float shift=2.3*retreat*retreat*retreat*size;
  float bound=shell+shift-1.42*size;
  backing=vec4(0.,0.,0.,shell+.38);
  if(bound>.15 && shell>.15){q=vec3(0.);return .68*bound;}
  if(layoutInfo.w<.5 && p.y>p.x)p=p.yx;
  p=rotate(-layoutInfo.w)*p;
  float a=layoutInfo.z;
  float along=abs(mod(z+a,4.*a)-2.*a)-a;
  backing.xyz=vec3(p.y,p.x-radius,along)/size;
  q=backing.xyz;
  q.y-=shift/size;
  q.xy=turn(pose.xy)*q.xy;
  q.yz=turn(pose.zw)*q.yz;
  float d=textureLod(shape,.5+q/3.,0.).r;
  return max(d*d,length(q)-1.42)*size;
}

float wall(vec3 point,out vec3 q,out bool lining,out bool arriving){
  float z=point.z+flight.x;
  float delay=clamp(point.z*3.,0.,15.);
  int k=min(14,int(delay));
  float wave=mix(pressure[k],pressure[k+1],delay-float(k))*motion.y;
  float sink=motion.x+.34*wave;
  float twist=flight.w;
  float compression=-.32*sink+.12*twist*cos(z*1.6)+motion.z*sin(9.*z);
  float dilation=1.+.11*twist*sin(2.4*z)+.045*sink;
  float spin=flight.y+.10*flight.x+twist*(.31*point.z+.12*sin(1.7*z));
  vec2 p=abs(rotate(spin)*point.xy);
  float radial=length(point.xy);
  // Let the new architecture appear down the tunnel first.
  float m=clamp((crossing-.24*(1.-smoothstep(0.,4.,point.z)))/.76,0.,1.);
  vec4 backing;
  arriving=false;
  float d=solid(volume,chamber,p,z,radial,compression,dilation,m,q,backing);
  if(crossing>0.){
    vec3 other;
    vec4 farWall;
    float b=solid(nextVolume,nextChamber,p,z,radial,compression,dilation,1.-m,other,farWall);
    if(b<d){arriving=true;q=other;d=b;}
    backing=mix(backing,farWall,m);
  }
  // Fold a transverse section of the same volume into the open end.
  // Lowering its distance changes the actual intercepts, shadows and
  // occlusion. Its two in-plane axes carry the print across the centre.
  if(viewLens.w>0.){
    float cap=1.97+9.6*(1.-viewLens.w)-.19*sink+.12*sin(z*1.36);
    float bound=cap-point.z-1.6;
    if(bound>.15)d=min(d,.7*bound);
    else{
      vec3 face=vec3(p.x,point.z-cap,p.y);
      vec3 a=face;
      a.y-=2.6*m*m*m;
      a.xy=turn(pose.xy)*a.xy;
      a.yz=turn(pose.zw)*a.yz;
      float v=textureLod(volume,.5+a/3.,0.).r;
      float ca=max(v*v,length(a)-1.42);
      if(ca<d){q=a;d=ca;arriving=false;}
      if(crossing>0.){
        vec3 b=face;
        b.y-=2.6*pow(1.-m,3.);
        b.xy=turn(pose.xy)*b.xy;
        b.yz=turn(pose.zw)*b.yz;
        v=textureLod(nextVolume,.5+b/3.,0.).r;
        float cb=max(v*v,length(b)-1.42);
        if(cb<d){q=b;d=cb;arriving=true;}
      }
      if(-face.y+.32<backing.w)backing=vec4(face,-face.y+.32);
    }
  }
  lining=backing.w<d;
  if(lining)q=backing.xyz;
  return min(backing.w,d);
}
float distanceToWall(vec3 point){
  vec3 q;
  bool lining,arriving;
  return wall(point,q,lining,arriving);
}

// A planar print on each face at high Preserve, drawn into tighter
// curves along its depth at low Preserve. No time, eye or screen position
// enters the address. Repeated cells share the same mirrored print.
vec2 address(vec3 q){
  float fold=1.-printMap.z;
  vec2 uv=rotate(fold*(1.9*q.y+.72*sin(4.*q.x)))*q.xz;
  uv+=fold*(.19*sin(q.y*5.+q.zx*3.)+.09*sin(q.y*12.+q.xz*6.));
  float aspect=printMap.x;
  return .5+uv*min(aspect,1.)/(vec2(aspect,1.)*printMap.y);
}

float field(vec3 q,bool arriving){
  float d=arriving?textureLod(nextVolume,.5+q/3.,0.).r:textureLod(volume,.5+q/3.,0.).r;
  return d*d;
}
vec3 pigment(vec3 q,float limit){
  vec2 uv=address(q);
  vec2 pixels=uv*vec2(textureSize(cover,0));
  float footprint=max(length(dFdx(pixels)),length(dFdy(pixels)));
  return textureLod(cover,uv,log2(max(1.,min(footprint,limit)))).rgb;
}
// The local field gradient follows the object even as pressure changes
// the world-space normal. Prefer one face except along bevels. Keep the
// front chart continuous across shallow ridges at high Preserve.
vec3 printed(vec3 q,float limit,bool lining,bool arriving){
  vec2 h=vec2(.022,0.);
  vec3 slope=abs(vec3(field(q+h.xyy,arriving)-field(q-h.xyy,arriving),
                      field(q+h.yxy,arriving)-field(q-h.yxy,arriving),
                      field(q+h.yyx,arriving)-field(q-h.yyx,arriving)));
  slope.y*=1.+2.7*printMap.z;
  slope/=max(.00001,max(slope.x,max(slope.y,slope.z)));
  vec3 weights=pow(slope,vec3(3.))+vec3(0.,.002,0.);
  weights/=dot(weights,vec3(1.));
  float planar=lining?1.:pow(printMap.z,4.);
  weights=mix(weights,vec3(0.,1.,0.),planar);
  return weights.x*pigment(q.yxz,limit)+weights.y*pigment(q,limit)
        +weights.z*pigment(q.xzy,limit);
}
vec3 strata(vec3 p){
  float vein=sin(3.*p.x+sin(7.*p.z)+4.*p.y);
  float band=.5+.5*cos(6.*vein+2.*p.z);
  vec3 base=mix(vec3(.045,.018,.12),vec3(.11,.67,.79),smoothstep(.0,1.,band));
  return mix(base,vec3(1.,.51,.22),smoothstep(.48,.98,vein));
}

void main(){
  vec2 view=(gl_FragCoord.xy-fract(res))/min(res.x,res.y);
  view=abs(framed(view));
  vec3 dir=normalize(vec3(flight.z*view,1.));
  float t=.05;
  vec3 q;
  bool hit=false,lining=false,arriving=false;
  for(int i=0;i<80;i++){
    float d=wall(t*dir,q,lining,arriving);
    if(d<.0026+.00165*t){hit=true;break;}
    t+=.74*d;
    if(t>10.)break;
  }
  vec3 point=t*dir;
  vec2 e=vec2(.007+.002*t,0.);
  vec3 n=normalize(vec3(
    distanceToWall(point+e.xyy)-distanceToWall(point-e.xyy),
    distanceToWall(point+e.yxy)-distanceToWall(point-e.yxy),
    distanceToWall(point+e.yyx)-distanceToWall(point-e.yyx))+vec3(0.,0.,-.00001));
  float ao=clamp(distanceToWall(point+.135*n)/.135,0.,1.);
  float key=max(0.,dot(n,normalize(-dir+vec3(.56,.36,-.38))));
  float front=max(0.,dot(-dir,n));
  float rim=pow(1.-min(front,1.),3.);
  // Limit filtering across silhouettes where depths are unrelated.
  float limit=4.*viewLens.z*t*flight.z*float(min(textureSize(cover,0).x,textureSize(cover,0).y))/(min(res.x,res.y)*printMap.y);
  vec3 ink=printMap.w>.5?printed(q,limit,lining,arriving):strata(q);
  float exposure=printMap.w>.5?clamp(.33/max(grade.w,.1),1.,1.43):1.;
  float diffuse=(.18+1.38*key+.52*front)*(.46+.62*ao);
  float gloss=(.33*pow(key,24.)+.23*rim)*ao*(1.+motion.w);
  vec3 lit=ink*mix(1.,exposure*diffuse,relief)+relief*gloss*(.38+.62*ink);
  // Compress only the brightest peaks, keeping saturated detail in light.
  float peak=max(lit.r,max(lit.g,lit.b));
  if(peak>.8)lit*=(1.-.2*exp(-5.*(peak-.8)))/peak;
  float haze=exp(-(.10+.105*relief)*max(t-1.,0.))*smoothstep(0.,2.,10.-t);
  color=vec4(finishColour(hit?lit*haze:vec3(0.)),1.);
}
