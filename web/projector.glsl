// Mirrored artwork is mapped in the same quadrant as the ray hits.
// A single image needs the signed screen coordinates in the reflection pass.
/*LENS*/
uniform highp sampler3D transport;
uniform vec3 selection; // final strength, recursive strength, density slice

// Work inside the current mirrored tile, then restore its handedness.
// This keeps derivatives continuous when a fold crosses the image edge.
vec2 selectRegion(vec2 uv,float strength){
  if(strength<=0.)return uv;
  vec2 tile=mod(uv,2.);
  vec2 local=1.-abs(tile-1.);
  vec2 size=vec2(textureSize(transport,0).xy);
  vec2 grid=(local*(size-1.)+.5)/size;
  vec2 delta=textureLod(transport,vec3(grid,selection.z),0.).rg;
  return uv+sign(1.-tile)*strength*delta;
}
vec2 pigmentUV(vec2 uv){
  return selectRegion(uv,selection.x);
}
vec2 guideUV(vec2 uv){
  return selectRegion(uv,selection.y);
}

uniform highp sampler2D walls;
uniform sampler2D structure;
uniform vec4 projector; // 3D mix, preserve, ray slope, relief
uniform vec3 eyeOffset; // camera position relative to the projection centre
uniform vec4 framing;   // cover centre and complex scale of this projection
uniform vec4 mirrorFrame; // quadrant pivot and complex scale, zero for single image

float rayDistance(vec4 wall){
  return dot(wall.rg,vec2(256.,1.))*(9./257.);
}
bool projectCover(){
  return art>.5 && projector.x>0. && projector.y>0.;
}
bool mirrorProjection(){
  return dot(mirrorFrame.zw,mirrorFrame.zw)>0.;
}
float wallLight(vec4 wall){
  return mix(1.,wall.a*4.,projector.x*projector.w);
}

// Reverse the rays of a fixed projector. A particular point on the
// tunnel gets the same address from either side of the alignment point.
// At that point all depths line up. As the eye moves, near ridges slide
// faster than distant ones and newly exposed surfaces carry their own UVs.
vec2 wallUV(vec2 nativeUV,vec2 view,vec4 wall,inout float width){
  vec3 direction=normalize(vec3(projector.z*view,1.));
  float distanceToWall=rayDistance(wall);
  vec3 p=eyeOffset+distanceToWall*direction;
  // The trace uses its far plane as a miss sentinel. The opening and
  // any surfaces behind the projector keep their native coordinates.
  if(distanceToWall>=8.9999 || p.z<=0.)return nativeUV;
  vec2 slope=p.xy/(1.05*p.z);
  float magnification=1.;
  if(mirrorProjection()){
    // Re-centre the artwork within the positive quadrant. Its render
    // target has half the dimensions of the full view.
    slope=mat2(mirrorFrame.zw,-mirrorFrame.w,mirrorFrame.z)*(slope-mirrorFrame.xy);
    magnification=.5*length(mirrorFrame.zw);
  }
  mat2 frame=mat2(framing.zw,-framing.w,framing.z);
  vec2 uv=framing.xy+frame*slope*min(aspect,1.)/vec2(aspect,1.);
  // Correct the address before the one pigment lookup. Broad connected
  // features align first. Leave folds beyond the illuminated footprint.
  float edge=max(abs(uv.x-.5),abs(uv.y-.5));
  float footprint=1.-smoothstep(.5,.82,edge);
  float detail=textureLod(structure,clamp(uv,0.,1.),0.).r;
  // A mirrored feature occupies less of the screen. Bring coherent
  // edges into focus earlier while letting quieter areas keep folding.
  float correction=1.-pow(1.-projector.y,1.25+(mirrorProjection()?2.45:.95)*detail);
  float alignment=correction*footprint*smoothstep(0.,.75,projector.x);
  alignment*=1.-viewLens.w*(1.-smoothstep(.15,1.6,length(view)));
  // A finite difference across two unrelated depths would select a
  // blurry mip on silhouettes. Use the local projected pixel footprint
  // at this hit's depth, retaining the native filter for residual folds.
  float scale=length(framing.zw)*projector.z/1.05*(distanceToWall*direction.z/p.z);
  width=mix(width,2.*viewLens.z*scale*magnification/min(res.x,res.y),alignment);
  return mix(nativeUV,uv,alignment);
}

float foldWidth(vec2 dx,vec2 dy){
  vec2 metric=vec2(aspect,1.)/min(aspect,1.);
  return max(length(dx*metric),length(dy*metric));
}
vec3 sampleWall(vec2 uv,float width){
  vec2 size=vec2(textureSize(cover,0));
  float mip=log2(max(1.,width*min(size.x,size.y)));
  return textureLod(cover,pigmentUV(uv),mip).rgb;
}
