#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D quarter;
uniform vec2 res;
out vec4 color;
void main(){
  ivec2 pixel=ivec2(abs(gl_FragCoord.xy-.5*res));
  color=texelFetch(quarter,pixel,0);
}
