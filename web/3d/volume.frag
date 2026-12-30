#version 300 es
precision highp float;
uniform float slice,side;
uniform int family;
out vec4 color;

float bulb(vec3 c){
  vec3 z=c;
  float dr=1.;
  for(int i=0;i<9;i++){
    float r=length(z);
    if(r>2.5)return .5*log(r)*r/dr;
    if(r<1.e-7)return 0.;
    float t=8.*acos(clamp(z.z/r,-1.,1.));
    float a=8.*atan(z.y,z.x+1.e-10);
    float r2=r*r,r4=r2*r2,r8=r4*r4;
    dr=8.*r8/r*dr+1.;
    z=c+r8*vec3(sin(t)*cos(a),sin(t)*sin(a),cos(t));
  }
  return 0.;
}

float sponge(vec3 p){
  p/=.81;
  vec3 q=abs(p)-1.;
  float d=length(max(q,0.))+min(0.,max(q.x,max(q.y,q.z)));
  float s=1.;
  for(int i=0;i<4;i++){
    vec3 a=abs(mod(s*p+1.,2.)-1.);
    float middle=max(min(a.x,a.y),min(max(a.x,a.y),a.z));
    d=max(d,(1./3.-middle)/s);
    s*=3.;
  }
  return .81*d;
}

float tetra(vec3 p){
  float scale=1.;
  for(int i=0;i<6;i++){
    if(p.x+p.y<0.)p.xy=-p.yx;
    if(p.x+p.z<0.)p.xz=-p.zx;
    if(p.y+p.z<0.)p.yz=-p.zy;
    p=2.*p-.78;
    scale*=.5;
  }
  return (length(p)-1.12)*scale;
}

float mandelbox(vec3 c){
  c*=3.95;
  vec3 p=c;
  float dr=1.;
  for(int i=0;i<11;i++){
    p=2.*clamp(p,-1.,1.)-p;
    float s=2.15/clamp(dot(p,p),.25,1.);
    p=p*s+c;
    dr=s*dr+1.;
    if(dot(p,p)>100.)break;
  }
  return (length(p)-2.)/(3.95*dr);
}

// Three-dimensional section of q² + c in four dimensions.
float julia(vec3 p){
  vec4 q=vec4(p,.09);
  float dr=1.;
  for(int i=0;i<12;i++){
    float r=length(q);
    if(r>3.)return .5*r*log(r)/dr;
    dr*=max(2.*r,.001);
    q=vec4(q.x*q.x-dot(q.yzw,q.yzw),2.*q.x*q.yzw)+vec4(-.47,.53,.18,.23);
  }
  return 0.;
}

vec3 ordered(vec3 p){
  p=abs(p);
  if(p.y>p.x)p.xy=p.yx;
  if(p.z>p.x)p.xz=p.zx;
  if(p.z>p.y)p.yz=p.zy;
  return p;
}

float crystal(vec3 p){
  float scale=1.;
  for(int i=0;i<7;i++){
    p=ordered(p);
    p.xy=mat2(.93969,.34202,-.34202,.93969)*p.xy;
    p=p*1.88-vec3(.85,.61,.09);
    scale/=1.88;
  }
  return (length(p)-1.05)*scale;
}

// The nearest child sits on the longest signed axis. Fold toward
// that branch before descending, keeping the parent at every scale.
float flake(vec3 p){
  float d=length(p)-.48,r=.48;
  for(int i=0;i<5;i++){
    p=ordered(p);
    p.x-=1.4*r;
    r*=.4;
    d=min(d,length(p)-r);
  }
  return d;
}

float rings(vec3 p){
  float d=2.,scale=1.;
  for(int i=0;i<4;i++){
    d=min(d,scale*(length(vec2(length(p.xy)-.74,p.z))-.121));
    p.xy=abs(p.xy);
    if(p.y>p.x)p.xy=p.yx;
    p=vec3(p.x-.71,p.z,p.y)*2.12;
    scale/=2.12;
  }
  return d;
}

void main(){
  vec3 p=(vec3(gl_FragCoord.xy,slice+.5)/side-.5)*3.;
  float d;
  if(family==0)d=bulb(p);
  else if(family==1)d=sponge(p);
  else if(family==2)d=tetra(p);
  else if(family==3)d=mandelbox(p);
  else if(family==4)d=julia(p);
  else if(family==5)d=crystal(p);
  else if(family==6)d=flake(p);
  else d=rings(p);
  // R8 with extra precision near the surface. Keep a margin around
  // the cache so clamped edges cannot extend into the camera path.
  color=vec4(sqrt(clamp(d,0.,1.)),0.,0.,1.);
}
