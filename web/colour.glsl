// Apply only to final colours. The quarter buffer can also contain packed
// coordinates during the opening, and the folds depend on original pigment.
uniform vec4 grade; // palette, Chill mix, brightness, cover RMS
vec3 finishColour(vec3 rgb){
  if(grade.y<=0.)return rgb;
  rgb=clamp(rgb,0.,1.);
  float luma=sqrt(dot(rgb*rgb,vec3(.2126,.7152,.0722)));
  // Lift dark midtones while keeping black and white fixed.
  float mid=luma/(luma+(1.-luma)*clamp(grade.w*1.9,.29,1.));
  vec3 toned=rgb;
  if(grade.x>2.5){
    // Keep fine contours from blinking when they cross a pixel boundary.
    float edge=clamp(.5*fwidth(luma),.012,.09);
    toned=vec3(smoothstep(grade.w-edge,grade.w+edge,luma));
  }else if(grade.x>1.5){
    toned=vec3(mid);
  }else if(grade.x>.5){
    vec3 night=vec3(.021,.029,.085),indigo=vec3(.17,.18,.37);
    vec3 sea=vec3(.17,.55,.61),mint=vec3(.79,.99,.91);
    toned=mix(night,indigo,smoothstep(0.,.39,mid));
    toned=mix(toned,sea,smoothstep(.18,.75,mid));
    toned=mix(toned,mint,smoothstep(.56,1.,mid));
  }
  // Avoid a rounding residue from the original RGB in monochrome.
  if(grade.y==1.&&grade.x>1.5)return vec3(toned.r*grade.z);
  return mix(rgb,toned*grade.z,grade.y);
}
