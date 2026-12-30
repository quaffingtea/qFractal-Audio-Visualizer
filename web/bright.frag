#version 300 es
precision highp float;
uniform sampler2D picture;
uniform float ceiling;
out vec4 color;

// Use peak channel brightness so deep blue and red can radiate too.
// Extract before averaging to retain very thin, intensely coloured lines.
vec3 emission(vec2 uv){
  vec3 c=textureLod(picture,uv,0.).rgb/ceiling;
  float peak=max(c.r,max(c.g,c.b));
  float chroma=peak-min(c.r,min(c.g,c.b));
  float vivid=smoothstep(.04,.52,chroma);
  float bright=smoothstep(.73-.27*vivid,1.-.06*vivid,peak);
  return c*bright*(.11+.89*vivid);
}
void main(){
  vec2 size=vec2(textureSize(picture,0));
  vec2 uv=gl_FragCoord.xy/ceil(.5*size);
  vec2 d=.5/size;
  color=vec4(.25*(emission(uv+d)+emission(uv-d)
                 +emission(uv+vec2(d.x,-d.y))+emission(uv+vec2(-d.x,d.y))),1.);
}
