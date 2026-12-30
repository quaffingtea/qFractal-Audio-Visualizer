#version 300 es
precision highp float;
/*LENS*/
uniform highp sampler3D volume;
uniform vec2 res;
uniform int mode;
uniform vec4 tunnel; // camera travel, winding, family blend, ray slope
uniform vec4 funnel;
uniform float pressure[16];
out vec4 color;

// Fold a helical sector around the optical axis. The varying radius is
// continuous in world space, including across axial cell boundaries.
float cavern(vec3 x){
  float z=x.z+tunnel.x;
  float rough=funnel.z;
  float delay=clamp(x.z*3.,0.,15.);
  int k=min(14,int(delay));
  float wave=mix(pressure[k],pressure[k+1],delay-float(k))*funnel.y;
  float sink=clamp(funnel.x+.42*wave,0.,1.);
  float scale=.82+.14*rough*cos(z*2.7+tunnel.y)+.06*sink;
  float lip=1.94-.31*sink+.15*rough*cos(z*1.6)+.19*exp(-x.z);
  float shell=lip-length(x.xy);
  // Large empty steps down the centre. Leave clearance for changes
  // in wall radius before getting close enough to read the cache.
  float bound=shell-1.28*scale;
  if(bound>.13)return bound*.72;
  float spin=(.12+.16*rough)*z+.14*rough*sin(1.7*z)+tunnel.y;
  float c=cos(spin),s=sin(spin);
  vec2 p=abs(mat2(c,s,-s,c)*x.xy);
  if(p.y>p.x)p=p.yx;
  p=mat2(.92388,-.382683,.382683,.92388)*p;
  vec3 q=vec3(p.x-lip,p.y,abs(mod(z+.65,1.3)-.65))/scale;
  q.xy=vec2(-q.y,q.x);
  vec2 fields=textureLod(volume,.5+q/3.,0.).rg;
  float m=tunnel.z;
  float d=mix(fields.x*fields.x,fields.y*fields.y,m)-.072*m*(1.-m);
  return min(shell+.22,d*scale);
}

void main(){
  vec2 view=mode>=3?(gl_FragCoord.xy-fract(res))/min(res.x,res.y)
                   :(2.*gl_FragCoord.xy-res)/min(res.x,res.y);
  view=framed(view);
  if(mode>=3)view=abs(view);
  vec3 dir=normalize(vec3(tunnel.w*view,1.));
  float t=.05;
  float eps=0.;
  bool hit=false;
  for(int k=0;k<64;k++){
    float d=cavern(dir*t);
    eps=.0018+.0016*t;
    if(d<eps){hit=true;break;}
    t+=.8*d;
    if(t>9.)break;
  }
  if(!hit)t=9.;
  vec3 point=t*dir;
  vec2 e=vec2(1.8*eps,0.);
  vec3 normal=normalize(vec3(
    cavern(point+e.xyy)-cavern(point-e.xyy),
    cavern(point+e.yxy)-cavern(point-e.yxy),
    cavern(point+e.yyx)-cavern(point-e.yyx))+vec3(0.,0.,-.00001));
  float ao=clamp(cavern(point+.12*normal)/.12,0.,1.);
  float key=max(0.,dot(normal,normalize(-dir+vec3(.5,.4,-.45))));
  float front=max(dot(-dir,normal),0.);
  float light=(.27+1.4*key+.52*front+.95*pow(key,16.))*(.51+.65*ao);
  light*=exp(-.30*max(t-1.,0.));
  // Preserve 16-bit ray distance for smooth texture coordinates, a
  // sideways normal component for refraction, and light for the material.
  // Ease the core back onto the native fractal sheet as the walls
  // flatten. The same footprint is used in the material projection.
  light=mix(light,1.,viewLens.w*(1.-smoothstep(.15,1.6,length(view))));
  float code=floor(t*(65535./9.)+.5);
  color=vec4(floor(code/256.)/255.,mod(code,256.)/255.,
             .5+.5*dot(normal.xy,vec2(dir.y,-dir.x)),light*.25);
}
