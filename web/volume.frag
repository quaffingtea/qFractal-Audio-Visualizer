#version 300 es
precision highp float;
uniform float slice;
out vec4 color;

// Exterior distance to a power-eight Mandelbulb. Bake once, so the
// inner tracing loop never iterates the fractal or evaluates its angles.
float bulb(vec3 c){
  vec3 z=c;
  float dr=1.;
  for(int i=0;i<9;i++){
    float r=length(z);
    if(r>2.5)return .5*log(r)*r/dr;
    if(r<1.e-7)return 0.;
    float t=8.*acos(clamp(z.z/r,-1.,1.));
    float a=8.*atan(z.y,z.x);
    float r2=r*r,r4=r2*r2,r8=r4*r4;
    dr=8.*r8/r*dr+1.;
    z=c+r8*vec3(sin(t)*cos(a),sin(t)*sin(a),cos(t));
  }
  return 0.;
}

// Carve the three crossing channels of a Menger sponge at each scale.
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
  return max(0.,.81*d);
}

void main(){
  vec3 c=(vec3(gl_FragCoord.xy,slice+.5)/256.-.5)*3.;
  // Two square-root encoded distances share a single filtered RG8 lookup.
  // Most of the precision is needed in the last few steps near a surface.
  color=vec4(sqrt(vec2(bulb(c),sponge(c))),0.,1.);
}
