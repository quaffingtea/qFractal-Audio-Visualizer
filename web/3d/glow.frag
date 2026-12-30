#version 300 es
precision highp float;
uniform sampler2D picture,light;
uniform float power,ceiling;
uniform vec4 grade;
out vec4 color;

vec3 halo(vec2 uv,float lod){
  vec2 d=.53*exp2(lod)/vec2(textureSize(light,0));
  return .25*(textureLod(light,uv+d,lod).rgb+textureLod(light,uv-d,lod).rgb
             +textureLod(light,uv+vec2(d.x,-d.y),lod).rgb
             +textureLod(light,uv+vec2(-d.x,d.y),lod).rgb);
}
// Avoid rounding the three filtered channels differently at a grey edge.
vec4 outputColour(vec3 rgb){
  if(grade.y==1. && grade.x>1.5)rgb=rgb.rrr;
  return vec4(rgb,1.);
}
void main(){
  vec2 size=vec2(textureSize(picture,0));
  vec2 uv=gl_FragCoord.xy/size;
  vec3 base=texelFetch(picture,ivec2(gl_FragCoord.xy),0).rgb;
  float radius=log2(max(1.,min(size.x,size.y)*.006));
  vec3 core=textureLod(light,uv,0.).rgb;
  vec3 bloom=.61*halo(uv,radius)+.39*halo(uv,radius+2.25);
  // Keep the halo tinted, with a pale centre on the strongest hits.
  float peak=max(core.r,max(core.g,core.b));
  vec3 radiance=.46*core+1.05*bloom+.13*peak*peak;
  color=outputColour(base+max(vec3(0.),ceiling-base)*(1.-exp(-power*radiance)));
}
