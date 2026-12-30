#version 300 es
precision highp float;
uniform sampler2D picture,light;
uniform float power,ceiling,clarity,cohesion;
uniform vec4 grade;
out vec4 color;

// Estimate the dominant edge direction from all three colour channels.
// Smooth along the edge and increase contrast across it. Where many
// unrelated directions collide, average the small fragments instead.
vec3 contour(vec2 uv,vec2 size,vec3 base){
  float r=max(1.,min(size.x,size.y)*.0035);
  vec2 d=r/size;
  vec3 east=texture(picture,uv+vec2(d.x,0.)).rgb;
  vec3 west=texture(picture,uv-vec2(d.x,0.)).rgb;
  vec3 north=texture(picture,uv+vec2(0.,d.y)).rgb;
  vec3 south=texture(picture,uv-vec2(0.,d.y)).rgb;
  vec3 x=east-west,y=north-south;
  float xx=dot(x,x),yy=dot(y,y);
  vec2 tensor=vec2(xx-yy,2.*dot(x,y));
  float alignment=length(tensor)/(xx+yy+.015);
  float angle=.5*atan(tensor.y,tensor.x+.000001);
  vec2 normal=vec2(cos(angle),sin(angle));
  vec2 along=vec2(-normal.y,normal.x)*d;
  vec3 line=.5*base+.25*(texture(picture,uv+along).rgb+texture(picture,uv-along).rgb);
  vec3 average=.25*(east+west+north+south);
  vec3 clean=mix(mix(base,average,.52),line,alignment);
  vec2 across=normal*d*2.;
  vec3 sides=.5*(texture(picture,uv+across).rgb+texture(picture,uv-across).rgb);
  vec3 bold=clean+.86*alignment*(clean-sides);
  return mix(base,clamp(bold,0.,ceiling),clarity);
}
float high(vec3 c){return max(c.r,max(c.g,c.b));}
float low(vec3 c){return min(c.r,min(c.g,c.b));}

// Each pixel follows its own neighbourhood. Similar light levels share
// pigment more readily than opposite sides of a light/dark boundary.
vec3 pigment(vec2 uv,float lod,float value){
  vec3 c=textureLod(picture,uv,lod).rgb;
  float delta=(value-high(c))/ceiling;
  return (c-low(c))/(1.+9.*delta*delta);
}
vec3 unify(vec2 uv,vec2 size,vec3 base){
  float value=high(base),chroma=value-low(base);
  float radius=max(1.,min(size.x,size.y)*mix(.004,.033,cohesion));
  float lod=log2(radius);
  // Bring small differences in light and shade together, but retain
  // a crisp boundary when a pixel stands far apart from its surroundings.
  vec3 local=textureLod(picture,uv,max(0.,lod-1.6)).rgb;
  float contrast=abs(high(local)-value)/ceiling;
  float gather=.88*cohesion*cohesion*(1.-smoothstep(.15,.55,contrast));
  float tone=mix(value,high(local),gather);
  float floorValue=mix(low(base),low(local),gather);
  vec2 d=radius/size;
  vec2 x=vec2(d.x,0.),y=vec2(0.,d.y);
  vec3 nearby=pigment(uv+x,lod,value)+pigment(uv-x,lod,value)
             +pigment(uv+y,lod,value)+pigment(uv-y,lod,value);
  nearby+=1.5*pigment(uv,max(0.,lod-1.),value);
  // Keep the dominant hue saturated instead of averaging toward grey.
  nearby-=low(nearby);
  float support=high(nearby);
  vec3 hue=nearby/max(.0001,support);
  vec3 original=(base-low(base))/max(.0001,chroma);
  float pull=cohesion*smoothstep(.01,.25,support/ceiling);
  return floorValue+(tone-floorValue)*mix(original,hue,pull);
}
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
  if(clarity>0.)base=contour(uv,size,base);
  if(cohesion>0.)base=unify(uv,size,base);
  if(power<=0.){color=outputColour(base);return;}
  float radius=log2(max(1.,min(size.x,size.y)*.006));
  vec3 core=textureLod(light,uv,0.).rgb;
  vec3 bloom=.61*halo(uv,radius)+.39*halo(uv,radius+2.25);
  // Keep the halo tinted, with a pale centre on the strongest hits.
  float peak=max(core.r,max(core.g,core.b));
  vec3 radiance=.46*core+1.05*bloom+.13*peak*peak;
  color=outputColour(base+max(vec3(0.),ceiling-base)*(1.-exp(-power*radiance)));
}
