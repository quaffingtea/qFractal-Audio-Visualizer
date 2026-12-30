#version 300 es
precision highp float;
precision highp int;
uniform sampler2D cover;
uniform highp sampler2D quarter;
uniform vec2 res;
uniform float unfold,aspect,art;
out vec4 color;
/*COLOUR*/
/*PROJECTOR*/

vec2 unpackUV(vec4 v){
  return (v.rg*256.+v.ba)/257.;
}

void main(){
  // Map both sides to the same texel, including on odd-sized viewports.
  ivec2 pixel=ivec2(abs(gl_FragCoord.xy-.5*res));
  vec4 encoded=texelFetch(quarter,pixel,0);
  if(unfold>=1.&&projectCover()&&mirrorProjection()){
    color=encoded;
    return;
  }
  vec3 rgb=encoded.rgb;
  vec4 wall=vec4(0.);
  if(projector.x>0.)wall=texelFetch(walls,pixel,0);
  bool singleImage=projectCover()&&!mirrorProjection();
  if(art>.5&&(unfold<1.||singleImage)){
    vec2 folded=unpackUV(encoded);
    float width=0.;
    if(singleImage){
      // Take differences in the same 2x2 groups as the original quadrant.
      // A window resize can change which screen pixels share a GPU quad.
      ivec2 last=textureSize(quarter,0)-1;
      vec2 x=unpackUV(texelFetch(quarter,min(last,pixel^ivec2(1,0)),0));
      vec2 y=unpackUV(texelFetch(quarter,min(last,pixel^ivec2(0,1)),0));
      width=foldWidth(x-folded,y-folded);
      vec2 view=(2.*gl_FragCoord.xy-res)/min(res.x,res.y);
      folded=wallUV(folded,signedFrame(view),wall,width);
      width=mix(max(aspect/res.x,1./res.y)/min(1.,aspect),width,unfold);
    }
    vec2 original=(gl_FragCoord.xy-.5*res)/vec2(aspect,1.)*max(aspect/res.x,1./res.y)+.5;
    // Interpolate positions so the cover stretches into its folds.
    vec2 uv=mix(original,folded,unfold);
    float edge=max(abs(original.x-.5),abs(original.y-.5));
    float matte=mix(1.-smoothstep(.5,.501,edge),1.,smoothstep(0.,.45,unfold));
    rgb=(singleImage?sampleWall(uv,width):texture(cover,pigmentUV(uv)).rgb)*matte;
  }
  if(projector.x>0.)rgb*=wallLight(wall);
  color=vec4(finishColour(rgb),1.);
}
