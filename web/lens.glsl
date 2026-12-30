// The same off-axis view drives the fractal, the rays and their reverse
// projection. Coordinates are normalized by half the short viewport side.
uniform vec4 viewLens; // offset xy, inverse zoom, flatten
vec2 framed(vec2 p){
  return p*viewLens.z+viewLens.xy;
}
vec2 signedFrame(vec2 p){
  return sign(p)*abs(framed(abs(p)));
}
