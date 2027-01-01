import { TILE } from '../core/blocks'

/** The glint over a held thing that carries powers: turns per second, half width of the band, brightness. */
export const SHINE = { speed: .35, width: .12, gain: .5 }

// Keep the same camera and light for the landscape, selection and fragments.
const header = `#version 300 es
precision highp float;
precision highp int;
uniform int pass;
uniform mat3 camera;
uniform vec2 lens;
uniform vec3 origin, eye;
uniform float time, daylight, dusk, reach, rain, flash;
uniform bool submerged;
out vec3 relative;
out vec2 uv;
out vec3 light;
flat out int tile, tint, overlay;
const int SKY=0, SOLID=1, CUTOUT=2, LIQUID=3, TARGET=4, CHIP=5, HAND=6, ORB=8;
`

export const vertex = header + `
layout(location=0) in uvec2 words;
uniform int faces[6], pigment;
uniform vec3 size, crop; // crop: how much of a picture fits on one unit of a box, and where it starts
uniform vec2 angles, glow; // glow: sky and lamp light where the player stands
uniform mat3 turn;
const vec2 corners[4]=vec2[](vec2(0,1),vec2(1),vec2(1,0),vec2(0));
const int order[6]=int[](0,1,2,0,2,3);
const vec3 axes[3]=vec3[](vec3(1,0,0),vec3(0,1,0),vec3(0,0,1));
mat2 rotate(float a) { return mat2(cos(a),sin(a),-sin(a),cos(a)); }
void main() {
  tile=0; tint=0; overlay=0; uv=vec2(0); light=vec3(1);
  if(pass==SKY){
    vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2)*2.-1.;
    relative=camera*vec3(p/lens,-1.);
    gl_Position=vec4(p,1,1);
    return;
  }
  if(pass==ORB){
    uv=corners[order[gl_VertexID%6]];
    relative=origin-eye+(camera[0]*(uv.x-.5)+camera[1]*(.5-uv.y))*size.x;
    tile=faces[0];
    light=vec3(size.y);
    vec3 view=transpose(camera)*relative;
    gl_Position=vec4(view.xy*lens,-view.z-.08,-view.z);
    return;
  }
  float sky=1., torch=0., shade=1.;
  if(pass<=LIQUID){
    uint a=words.x,b=words.y,side=(b>>8)&7u;
    uvec3 at=uvec3(a&511u,(a>>18)&4095u,(a>>9)&511u);
    relative=origin-eye+vec3(at)/16.;
    uv=corners[a>>30];
    if(side<6u){
      // A part of a block shows its own part of the picture. On a far edge the cell ends at 16, not at 0.
      bvec2 flip=bvec2(side==1u||side==4u, side!=3u), far=bvec2((uv.x>.5)!=flip.x, (uv.y>.5)!=flip.y);
      uvec2 c=uvec2(side<2u ? at.z : at.x, side==2u||side==3u ? at.z : at.y);
      vec2 q=vec2(far.x ? ((c.x-1u)&15u)+1u : c.x&15u, far.y ? ((c.y-1u)&15u)+1u : c.y&15u)/16.;
      uv=vec2(flip.x ? 1.-q.x : q.x, flip.y ? 1.-q.y : q.y);
    } else if(side==7u){
      // A torch is painted in the middle of its picture and may hang at any side.
      uint s=(b>>27)&15u;
      uv=vec2(7.+2.*uv.x, s==10u ? 4.+2.*uv.y : s==5u ? 14.+2.*uv.y : 3.+10.*uv.y)/16.;
    }
    tile=int(b&255u);
    tint=int((b>>25)&3u);
    overlay=int(b>>31);
    sky=float((b>>13)&63u)/60.;
    torch=float((b>>19)&63u)/60.;
    shade=float((b>>27)&15u)*.1*(1.-.145*float((b>>11)&3u));
  } else {
    int face=gl_VertexID/6, axis=face/2;
    float signum=float(face%2)*2.-1.;
    vec3 n=axes[axis]*signum;
    vec3 up=axis==1 ? -signum*axes[2] : axes[1];
    uv=corners[order[gl_VertexID%6]];
    vec3 p=(n*.5+cross(up,n)*(uv.x-.5)+up*(.5-uv.y))*size;
    vec3 lit=pass==HAND ? turn*n : n;
    shade=.78+.22*lit.y-.12*abs(lit.x);
    // A flat picture made solid: its front and back stand in twelve layers, its four narrow sides stay empty.
    if(pass>=HAND && size.z<.05){
      p=axis==2 ? vec3(p.xy,(float(gl_InstanceID)/11.-.5)*size.z) : vec3(0);
      if(face==4) uv.x=1.-uv.x;
      if(gl_InstanceID!=(face==5 ? 11 : 0)) shade*=.74;
    }
    // Negative scale marks a tread. Project the entire block before turning it.
    if(pass>=HAND && crop.x<0.){
      p.yz+=crop.yz;
      uv=.5-vec2(dot(p,cross(up,n)),-dot(p,up))*crop.x;
    }
    if(pass==HAND){
      p=turn*p;
      sky=glow.x; torch=glow.y;
      if(crop.x>0.) uv=crop.yz+uv*(axis==0 ? size.zy : axis==1 ? size.xz : size.xy)*crop.x;
    } else {
      // Out in the world the tilt comes first. A flat thing tilts in its own plane: an arrow along its flight, a tool with the arm.
      if(pass>HAND){
        if(size.z<.05) p.xy=rotate(angles.y)*p.xy;
        else p.yz=rotate(angles.y)*p.yz;
      }
      p.xz=rotate(angles.x)*p.xz;
      if(pass<HAND) p.yz=rotate(angles.y)*p.yz;
    }
    relative=origin+p;
    if(pass!=HAND) relative-=eye;
    tile=faces[face];
    tint=pigment;
    if(pigment==1 && face!=3) { tint=0; overlay=axis==1 ? 0 : 1; }
    if(pass==CHIP) uv=uv*.25+.375;
  }
  vec3 sun=mix(vec3(.34,.41,.60),vec3(1.,.99,.96),daylight);
  sun+=dusk*vec3(.20,.025,-.09);
  sun*=1.-rain*.38;
  sun+=vec3(.32,.36,.46)*flash;
  light=shade*max(vec3(.065,.065,.09)+sun*sky*sky*.95,vec3(1.23,.86,.49)*torch*torch);
  if(pass==HAND) light=max(light,shade*vec3(.30,.30,.36)); // your own hand never turns into a black shape
  vec3 view=pass==HAND ? relative : transpose(camera)*relative;
  gl_Position=vec4(view.xy*lens,-view.z-.08,-view.z);
}
`

export const fragment = header.replace(/\bout\b/g,'in') + `
uniform highp sampler2DArray tiles;
uniform highp sampler2DArray icons;
uniform vec3 sunDir;
uniform int fracture;
uniform float shine; // 1 while the thing in the hand carries powers
out vec4 color;

float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
vec3 skyColor(vec3 ray){
  if(submerged) return vec3(.035,.21,.41)*(.55+.45*daylight);
  vec3 horizon=mix(vec3(.095,.13,.245),vec3(.76,.88,.98),daylight);
  float glow=dusk*(1.-rain)*(.36+.64*abs(dot(ray,sunDir)));
  horizon=mix(horizon,vec3(1.,.565,.344),glow);
  vec3 zenith=mix(vec3(.022,.035,.115),vec3(.18,.48,.86),daylight);
  float h=smoothstep(-.075,.79,ray.y);
  vec3 base=mix(horizon,zenith,mix(h,floor(h*16.)/16.,dusk*.56));
  vec3 stormH=mix(vec3(.06,.07,.11),vec3(.34,.38,.44),daylight);
  vec3 stormZ=mix(vec3(.03,.035,.06),vec3(.20,.24,.30),daylight);
  vec3 storm=mix(stormH,stormZ,h);
  return mix(base,storm,rain*.85)+vec3(.42,.46,.55)*flash;
}
vec3 sky(vec3 ray){
  vec3 c=skyColor(ray);
  if(submerged) return c;
  float clearSky=1.-smoothstep(.05,.65,rain);
  float alignment=dot(ray,sunDir);
  vec2 tangent=vec2(dot(ray.xy,vec2(-sunDir.y,sunDir.x)),ray.z);
  float box=max(abs(tangent.x),abs(tangent.y));
  vec2 stars=ray.xz/(1.+max(0.,ray.y))*170.;
  float seed=hash(floor(stars));
  if(clearSky>.01 && seed>.982 && all(lessThan(abs(fract(stars)-.5),vec2(.115))))
    c+=clearSky*(1.-daylight)*smoothstep(.01,.25,ray.y)*vec3(.9,.94,1.)*(.75+.2*sin(time+seed*700.));
  if(clearSky>.01){
    if(alignment>0.){
      c+=clearSky*vec3(.38,.23,.09)*exp(-9.*box)*smoothstep(-.12,.03,sunDir.y);
      if(box<.072) c=mix(c,vec3(1.,.98,.78),clearSky);
    } else if(box<.055){
      c=mix(c,vec3(.81,.88,1.)-.13*step(.74,hash(floor(tangent*92.))),clearSky);
    }
  }
  if(ray.y>.025){
    vec2 cell=floor((eye.xz+ray.xz/ ray.y*63.+vec2(time*1.35,0.))/vec2(11.,8.));
    float cl=hash(floor(cell/vec2(4.,3.)))*.62+hash(cell)*.38;
    if(cl>.66-rain*.22){
      vec3 cloud=mix(vec3(.15,.17,.29),vec3(.99,.99,1.),daylight);
      cloud+=dusk*(1.-rain)*vec3(.32,.08,-.06);
      cloud=mix(cloud,mix(vec3(.07,.08,.12),vec3(.30,.33,.39),daylight),rain*.85)+vec3(.35,.38,.46)*flash;
      c=mix(c,cloud,(cl>.75-rain*.18?.94:.75)*smoothstep(.025,.19,ray.y));
    }
  }
  return c;
}
void main() {
  if(pass==SKY){color=vec4(sky(normalize(relative)),1);return;}
  if(pass==TARGET){
    vec2 edge=min(uv,1.-uv)/max(fwidth(uv),vec2(.0001));
    if(min(edge.x,edge.y)<1.45){color=vec4(.04,.036,.055,.82);return;}
    if(fracture<0) discard;
    color=texture(tiles,vec3(uv,float(fracture)));
    color.a*=.78;
    return;
  }
  int layer=tile;
  if(layer<1024 && (layer==${TILE.water_still_0} || layer==${TILE.water_flow_0} || layer==${TILE.lava_still_0}))
    layer+=int(mod(time*5.,4.));
  vec4 texel=layer>=1024 ? texture(icons,vec3(uv,float(layer-1024))) : texture(tiles,vec3(uv,float(layer)));
  vec3 grass=vec3(.55,.87,.31);
  if(tint==1) texel.rgb*=grass;
  if(tint==2) texel.rgb*=vec3(.36,.73,.265);
  if(tint==3) texel.rgb*=vec3(.24,.57,.97);
  if(overlay!=0){
    vec4 tuft=texture(tiles,vec3(uv,${TILE.grass_side_overlay}.));
    texel.rgb=mix(texel.rgb,tuft.rgb*grass,tuft.a);
  }
  if(texel.a<(pass==CUTOUT?.42:.04)) discard;
  if(pass==CUTOUT) texel.a=1.;
  float fog=pass==HAND ? 0. : smoothstep(reach*(submerged?.06:mix(.53,.35,rain)),reach,length(relative));
  color=vec4(mix(texel.rgb*light,skyColor(normalize(relative)),fog),texel.a);
  if(pass==HAND && shine>0.) color.rgb+=shine*${SHINE.gain}*smoothstep(${SHINE.width},0.,abs(fract(uv.x+uv.y-time*${SHINE.speed})-.5))*vec3(.6,.66,.8);
}
`

/** The fishing line: world positions through the same camera as the landscape, one flat dark colour. */
export const lineVertex = `#version 300 es
precision highp float;
layout(location=0) in vec3 at;
uniform mat3 camera;
uniform vec2 lens;
uniform vec3 eye;
void main() {
  vec3 view=transpose(camera)*(at-eye);
  gl_Position=vec4(view.xy*lens,-view.z-.08,-view.z);
}
`
export const lineFragment = `#version 300 es
precision highp float;
out vec4 color;
void main() { color=vec4(.07,.07,.09,1.); }
`
