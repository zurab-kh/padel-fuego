// Material model shared by the two drivers. Shader bodies use only constructors,
// local declarations and arithmetic common to both languages.
const lighting = `
  vec4 pixel = sampleMap(uv);
  if (obj.flags.z == 2.0) { pixel = vec4(1.0,1.0,1.0,pixel.g); }
  if (obj.flags.z == 1.0) { pixel = vec4(pow(pixel.rgb,vec3(2.2)),pixel.a); }
  vec3 base = pixel.rgb * tint.rgb * obj.color.rgb;
  if(obj.flags.x>0.5 && obj.opts.w<0.5){
    base=pixel.rgb * obj.color.rgb;
    // The last two mask channels carry heel-to-toe distance and sole height.
    if(tint.g<0.13){
      float z=tint.r;
      float h=tint.g;
      float cuff=1.0-smoothstep(0.094,0.11,h+0.046*smoothstep(0.45,0.98,z));
      float side=1.0-smoothstep(0.002,0.005,abs(h-0.032-z*0.057));
      float lace=step(0.42,z)*step(z,0.74)*smoothstep(0.059,0.083,h)*smoothstep(0.3,0.8,cos(z*92.0));
      vec3 panel=mix(vec3(0.012,0.036,0.076),vec3(0.035,0.35,0.49),side);
      panel=mix(panel,vec3(0.59,0.69,0.75),max(lace,1.0-smoothstep(0.016,0.022,h)));
      base=mix(base,panel,cuff);
    }
  }
  float opacity = pixel.a * tint.a * obj.color.a;

  vec3 eye = normalize(cam.eye.xyz - world);
  vec3 n = normalize(norm);
  if (dot(n,eye)<0.0) { n = -n; }
  float mode = obj.flags.y;
  // Build a tangent frame from the actual deformed surface, including UV seams.
  if(mode==7.0 && cam.right.w>0.0){
    vec3 dp1=dFdx(world);
    vec3 dp2=dFdy(world);
    vec2 st1=dFdx(uv);
    vec2 st2=dFdy(uv);
    vec3 u=cross(dp2,n);
    vec3 v=cross(n,dp1);
    vec3 tanU=u*st1.x+v*st2.x;
    vec3 tanV=u*st1.y+v*st2.y;
    float inv=1.0/sqrt(max(0.00000000000001,max(dot(tanU,tanU),dot(tanV,tanV))));
    vec3 bump=relief(uv)*2.0-vec3(1.0);
    float detailWeight=1.0-smoothstep(3.0,12.0,length(cam.eye.xyz-world));
    n=normalize(n+(tanU*bump.x+tanV*bump.y)*inv*mix(0.13,0.68,detailWeight));
  }
  if(opacity<obj.glow.a){discard;}
  vec3 lit = base;
  float q = cam.right.w;
  vec3 emission = obj.glow.rgb;
  if (obj.flags.w>0.5) { emission = emission * pixel.rgb; }
  if(mode==10.0){
    float skylight=1.0-smoothstep(-13.15,-12.75,world.x);
    lit=base*mix(vec3(0.85,0.82,0.69),vec3(3.9,3.35,2.1),skylight);
    lit=lit*(0.66+0.34*smoothstep(0.0,4.0,world.y));
  } else if(mode==6.0){
    float dusk=smoothstep(15.0,23.0,world.y);
    vec3 zenith=mix(vec3(0.009,0.014,0.048),vec3(0.17,0.34,0.6),step(1.5,cam.arena.x));
    lit=mix(base,zenith,dusk);
  } else if (mode==5.0) {
    float flash=pow(max(0.0,sin(cam.eye.w*3.1+floor(world.x*3.0)+floor(world.z*2.7))),48.0);
    lit=base*(1.08+cam.arena.y*0.64)+base*flash*cam.arena.y*4.8;
  } else if (mode == 4.0) {
    float edge = abs(dot(n,eye));
    float haze = 0.9+0.10*sin(dot(world,vec3(3.0,1.7,-2.4))+cam.eye.w*0.53);
    float path=1.0-0.45*abs(dot(eye,normalize(vec3(0.45,0.87,0.21))));
    haze=haze*path*(1.0+0.18*sin(world.y*3.2+cam.eye.w*0.5));
    // Integrate density along the chord through the floodlight cone.
    float depth=clamp(2.0*edge/(0.45+2.6*uv.y),0.0,2.1);
    float density=0.0;
    for(int j=0;j<4;j++){
      vec3 p=world-eye*depth*(float(j)+0.5)*0.25;
      float dust=sin(dot(p,vec3(3.1,-2.2,0.82))+cam.eye.w*0.65);
      density=density+0.22+0.032*dust+0.012*sin(p.z*14.0+p.y*8.0+cam.eye.w);
    }
    haze=haze*(1.0-exp(-density*depth*2.7));
    lit=base*mix(vec3(0.85,0.91,1.0),vec3(1.8),smoothstep(0.58,1.0,uv.y));
    opacity = haze*smoothstep(0.0,0.87,uv.y)*(1.0-smoothstep(0.97,1.0,uv.y))*edge*edge*0.23;
  } else if (mode > 0.0) {
    float rough = clamp(obj.surface.x,0.08,1.0);
    float metal = obj.surface.y;
    if (mode == 2.0) {
      if(cam.arena.x==0.0){base=base*vec3(1.0,0.83,0.9);}
      if(cam.arena.x==1.0){base=base*vec3(0.98,0.56,1.22);}
      if(cam.arena.x==2.0){base=base*vec3(0.95,1.1,0.52);}
      float line = smoothstep(0.13,0.75,base.r);
      emission = emission + vec3(0.57,0.81,0.92)*line;
      if (q>0.0) {
        vec3 detail = fiber(uv*vec2(14.0,28.0));
        n = normalize(n + vec3(detail.x,0.0,-detail.y)*0.28);
        float nap=sin(world.z*3.14159)*0.035+detail.z*0.10;
        if(q>1.5){
          vec3 grain=fiber(uv*vec2(4.0,8.0)+detail.xy*0.002);
          nap=nap+grain.x*0.11+grain.y*0.045;
          n=normalize(n+vec3(grain.x,0.0,grain.y)*0.095);
        }
        base=base*(1.0+nap+0.045*detail.y);
        rough = clamp(0.8+0.14*detail.z,0.59,0.98);
      }
    }
    vec3 sun = normalize(vec3(-5.4,17.0,-4.8));
    if(cam.arena.x==3.0){sun=normalize(vec3(-1.0,0.5,-0.58));}
    float visibility = 1.0;
    if (obj.opts.x>0.5 && q>0.0) {
      vec4 clip = cam.light * vec4(world+n*0.014,1.0);
      vec3 p = clip.xyz/clip.w*0.5+vec3(0.5);
      if (max(abs(p.x-0.5),abs(p.y-0.5))<0.499) { visibility = shadow(p); }
    }
    float nv = clamp(dot(n,eye),0.0,1.0);
    float fres = pow(1.0-nv,4.0);
    vec3 refl = reflect(-eye,n);
    vec3 sky = mix(vec3(0.075,0.065,0.11),vec3(0.33,0.43,0.56),n.y*0.5+0.5);
    vec3 radiance = sky + vec3(1.04,0.92,0.79)*max(dot(n,sun),0.0)*visibility;
    radiance = radiance + vec3(0.24,0.35,0.49)*max(dot(n,normalize(vec3(6.0,7.0,11.0))),0.0);
    if(cam.arena.x==0.0) {
      radiance=radiance*vec3(1.11,0.89,0.83)+vec3(0.38,0.11,0.04)*max(0.0,-n.z);
    } else if(cam.arena.x==2.0) {
      radiance=radiance*1.13+vec3(0.17,0.16,0.12);
    }
    vec3 gloss = vec3(0.0);
    if(cam.arena.x==3.0){
      // Project each west window onto the court, including the round head
      // and the transoms. Same sun direction as the moving shadow map.
      float run=world.x+13.2;
      float elevation=world.y+run*0.50;
      float bay=abs(fract((world.z-run*0.58)/4.4)-0.5)*4.4;
      float arch=length(vec2(bay,max(0.0,elevation-9.02)));
      float aperture=(1.0-smoothstep(1.59,1.87,arch))*smoothstep(1.95,2.12,elevation);
      float bar=abs(fract(elevation/0.875+0.19)-0.5);
      float mullion=abs(fract(bay/0.687)-0.5);
      float grille=0.56+0.44*smoothstep(0.0,0.14,min(bar,mullion));
      float sunlight=aperture*grille*visibility*max(0.0,dot(n,sun));
      radiance=vec3(0.36,0.45,0.55)+vec3(2.85,2.02,1.1)*sunlight;
      radiance=radiance+vec3(0.24,0.16,0.09)*max(0.0,-n.x);
      if(mode==2.0){
        base=mix(base*vec3(1.05,0.86,0.59),base,smoothstep(0.15,0.6,base.r));
        emission=emission*0.36;
        float perimeter=max(abs(world.x)*0.2,abs(world.z)*0.1);
        radiance=radiance*(1.0-0.42*smoothstep(0.85,1.0,perimeter));
        radiance=radiance*(1.0-0.22*(1.0-smoothstep(0.0,0.36,abs(world.z))));
      }
      if(mode==1.0 && world.y<0.0 && n.y>0.97){
        // Honed limestone around the playing surface. Break the reflection
        // at the grout joints and vary the stone tone from slab to slab.
        vec2 tile=world.xz*vec2(0.82,1.22);
        tile.x=tile.x+0.5*fract(floor(tile.y)*0.5)*2.0;
        vec2 seam=abs(fract(tile)-vec2(0.5));
        float cement=smoothstep(0.474,0.499,max(seam.x,seam.y));
        float tinting=fract(sin(dot(floor(tile),vec2(64.5,26.8)))*362.8);
        float wear=sin(21.3*world.x+sin(7.0*world.z))*sin(38.0*world.z)*0.036;
        base=vec3(0.205,0.158,0.107)*(0.82+tinting*0.26+wear)*(1.0-0.42*cement);
        metal=0.0;
        rough=0.47+0.2*tinting+0.28*cement;
      }
      gloss=vec3(1.0,0.81,0.53)*sunlight*pow(max(0.0,dot(refl,sun)),24.0);
    }else if (q>1.5) {
      for (int i=0;i<4;i++) {
        float sx = 1.0-2.0*float(i&1);
        float sz = 1.0-2.0*float(i>>1);
        vec3 toLamp = vec3(4.48*sx,5.93,6.0*sz)-world;
        vec3 l = normalize(toLamp);
        float cone = dot(l,normalize(vec3(sx*4.93,5.93,sz*2.28)));
        float flux = smoothstep(0.73,0.985,cone)*22.0/(6.0+dot(toLamp,toLamp));
        vec3 lamp = mix(vec3(1.0,0.56,0.29),vec3(0.34,0.76,1.0),0.5+0.5*sx);
        radiance = radiance+lamp*flux*max(dot(l,n),0.0);
        gloss = gloss+lamp*flux*pow(max(dot(refl,l),0.0),mix(125.0,8.0,rough))*(1.0-rough);
      }
    } else { radiance = radiance + vec3(0.2); }
    vec3 env = mix(vec3(0.015,0.09,0.13),vec3(0.30,0.42,0.6),smoothstep(-0.15,0.38,refl.y));
    float band = abs(refl.y-0.13);
    vec3 led = mix(vec3(1.0,0.23,0.04),vec3(0.04,0.58,1.0),smoothstep(-0.28,0.28,refl.x));
    env = env + led*(1.0-smoothstep(0.005,0.025+rough*0.13,band))*(1.0-rough)*2.1;
    if(q>1.5 && (mode==3.0 || metal>0.15)) {
      vec3 horizon=panorama(refl,rough);
      env=env*0.52+horizon*horizon*(0.6+0.55*smoothstep(-0.2,0.22,refl.y));
    }
    if(cam.arena.x==3.0){
      float reach=(13.2-world.x*sign(refl.x))/max(abs(refl.x),0.01);
      float winY=world.y+reach*refl.y;
      float winZ=abs(fract((world.z+reach*refl.z)/4.4)-0.5)*4.4;
      float portal=1.0-smoothstep(1.58,1.92,length(vec2(winZ,max(0.0,winY-9.02))));
      portal=portal*smoothstep(1.94,2.2,winY)*(1.0-smoothstep(20.0,22.0,abs(world.z+reach*refl.z)));
      env=vec3(0.08,0.062,0.041)+portal*vec3(1.45,1.13,0.63);
      if(mode==3.0){
        float lattice=abs(fract(winY/0.875+0.19)-0.5);
        env=env*(0.6+0.4*smoothstep(0.01,0.09,lattice));
      }
      led=vec3(0.73,0.58,0.35);
    }
    vec3 f0 = mix(vec3(0.035),base,metal);
    lit = base*radiance*(1.0-0.7*metal) + env*(f0+vec3(fres*0.36))*(1.0-rough*0.79) + gloss*(f0+vec3(0.23));
    if (mode == 3.0) {
      float rim = smoothstep(0.45,0.5,abs(uv.x-0.5));
      // Reflect the high strips above the spectator stands at grazing angles.
      float strip=1.0-smoothstep(0.002,0.018,abs(refl.y-0.18));
      float grill=0.68+0.32*cos(refl.x*62.0+refl.z*32.0);
      env=env+led*strip*grill*0.46;
      lit = env*(0.76+fres*0.46) + gloss + vec3(0.05,0.22,0.30)*rim;
      opacity = 0.058+0.30*fres+0.06*rim+0.11*min(1.0,length(gloss));
    }
    if((mode==7.0 || mode==8.0) && q>0.0){
      float luminance=dot(base,vec3(0.21,0.72,0.07));
      float dark=1.0-smoothstep(0.018,0.095,luminance);
      float warm=smoothstep(0.022,0.18,base.r-base.b)*smoothstep(0.012,0.07,base.g-base.b);
      float wrap=max(0.0,dot(n,-sun)*0.55+0.45);
      vec3 rimLight=mix(vec3(1.0,0.56,0.26),vec3(0.24,0.68,1.0),smoothstep(-0.45,0.45,n.x));
      lit=lit+vec3(0.21,0.068,0.028)*warm*wrap+rimLight*fres*(0.18+0.17*dark);
      // Broad cheek fill and a tangent highlight on dark hair. Fade fine
      // material features outside the close-up to prevent shimmer.
      float closeup=1.0-smoothstep(2.6,5.0,length(world-cam.eye.xyz));
      float sheen=pow(max(0.0,1.0-abs(n.y-0.44)),8.0);
      float strands=0.85+0.15*sin(uv.x*398.0+sin(uv.y*52.0));
      lit=lit+closeup*(rimLight*dark*sheen*strands*0.074+base*warm*(1.0-nv)*0.23);
      if(mode==7.0){
        float fabric=tint.b;
        float thread=sin(uv.x*1420.0)*sin(uv.y*1260.0);
        float nearFade=1.0-smoothstep(2.0,4.0,length(world-cam.eye.xyz));
        float folds=sin(uv.y*89.0+sin(uv.x*43.0)*2.1)*0.043;
        lit=lit*(1.0+fabric*nearFade*(thread*0.036+folds))+fabric*rimLight*fres*0.13;
      }
    }
    if (obj.flags.x>0.5) {
      lit = lit + vec3(0.16,0.24,0.35)*fres + base*0.19;
    }
  }
  if(obj.surface.z==0.0 && abs(obj.surface.w)>4.0) {
    float plane=obj.surface.w;
    vec3 ray=world-cam.eye.xyz;
    float t=0.0;
    if(abs(plane)>8.0){t=(plane-cam.eye.z)/ray.z;}
    else {t=(plane-cam.eye.x)/ray.x;}
    vec3 hit=cam.eye.xyz+ray*t;
    if(t<0.0 || t>1.0 || hit.y<0.0 || hit.y>3.0){discard;}
    if(abs(plane)>8.0) {if(abs(hit.x)>5.0){discard;}}
    else {if(abs(hit.z)<6.0 || abs(hit.z)>10.0){discard;}}
    float glancing=1.0-abs(eye.z);
    if(abs(plane)<8.0){glancing=1.0-abs(eye.x);}
    opacity=(0.105+0.22*glancing*glancing)*(1.0-smoothstep(2.55,3.0,hit.y));
    lit=lit*vec3(0.7,0.84,0.94);
  }
  float dist = length(world-cam.eye.xyz);
  float fog = smoothstep(14.0,42.0,dist)*obj.opts.y*0.19;
  if(cam.arena.x==3.0 && mode>0.0){
    // Scattered light along the camera ray, bounded by the visible surface.
    float air=0.0;
    for(int k=0;k<5;k++){
      vec3 sampleAt=world+eye*dist*((float(k)+0.5)*0.2);
      float shaft=abs(fract((sampleAt.z-(sampleAt.x+13.2)*0.58)/4.4)-0.5);
      float fromSill=sampleAt.y+(sampleAt.x+13.2)*0.5;
      air=air+(1.0-smoothstep(0.25,0.46,shaft))*(1.0-smoothstep(8.7,10.6,fromSill));
    }
    float veil=min(0.17,dist*0.0035)*(0.4+air*0.12);
    lit=mix(lit,vec3(0.67,0.47,0.26),veil);
    fog=fog*0.5;
  }
  return vec4(mix(lit,vec3(0.022,0.038,0.088),fog)+emission,opacity);
`;

const vertex = `
  vec4 pos = vec4(position,1.0);
  vec4 localN = vec4(normal,0.0);
  if (obj.flags.x>0.5) {
    mat4 skin = rig.pose[int(ids.x)]*weights.x + rig.pose[int(ids.y)]*weights.y +
                rig.pose[int(ids.z)]*weights.z + rig.pose[int(ids.w)]*weights.w;
    pos = skin*pos;
    localN = skin*localN;
  }
  vec4 wp = obj.model * inst * pos;
  if (obj.flags.x>0.5) {
    float wave = 0.79+0.21*sin(obj.cloth.w+position.y*35.0+position.x*16.0);
    wp = wp + vec4(obj.cloth.xyz*(color.x*wave)+obj.hair.xyz*color.y,0.0);
  }
  if (obj.surface.z==0.0 && abs(obj.surface.w)>4.0) {
    if (abs(obj.surface.w)>8.0) {wp.z=2.0*obj.surface.w-wp.z;}
    else {wp.x=2.0*obj.surface.w-wp.x;}
  }
  if(obj.flags.y==9.0){
    float loose=(1.0-tex.y)*(1.0-tex.y);
    float phase=cam.eye.w*2.35+wp.x*1.72+tex.y*6.4;
    wp.z=wp.z+loose*(0.32*sin(phase)+0.085*sin(phase*2.4));
    wp.x=wp.x+loose*0.13*sin(phase*0.6);
    localN.x=localN.x-0.42*loose*cos(phase);
  }
  if (obj.flags.y==5.0) {
    float wave = sin(wp.x*3.1+wp.z*1.7+cam.eye.w*5.2);
    float cheer = cam.arena.y*(0.6+0.4*wave);
    float sway=sin(wp.x+wp.z*1.4+cam.eye.w*2.5);
    wp.z=wp.z+color.x*sway*(0.032+cheer*0.11);
    wp.y=wp.y+color.x*(wave*0.024+cheer*0.34);
    wp.x=wp.x+color.x*sin(cam.eye.w*3.0+wp.z)*0.043;
  }
  if (obj.surface.z>0.0) {
    wp = wp + vec4(cam.right.xyz*(tex.x-0.5)*obj.surface.z + cam.up.xyz*(tex.y-0.5)*obj.surface.w,0.0);
  }
  vec4 worldN = obj.inverseT*inst*localN;
  vec4 paint = instanceColor*mix(vec4(1.0),color,obj.opts.w);
  if(obj.flags.x>0.5 && obj.opts.w<0.5){paint=vec4(color.z,color.w,color.x,1.0);}
  vec2 coords = tex*obj.uv.xy+obj.uv.zw;
`;

const bright = `
  vec3 c = sceneColor(uv+stepUV*vec2(-1.0,-1.0))+sceneColor(uv+stepUV*vec2(1.0,-1.0))+
           sceneColor(uv+stepUV*vec2(-1.0,1.0))+sceneColor(uv+stepUV*vec2(1.0,1.0));
  c = c*0.25;
  return vec4(c*smoothstep(0.80,1.43,max(c.r,max(c.g,c.b))),1.0);
`;
const finish = `
  vec3 c = sceneColor(uv);
  // A directional two-tap resolve along diagonal edges. Do not blur type,
  // flat surfaces or thin straight court markings. High uses hardware MSAA.
  if (!bloomOn) {
    vec3 weights = vec3(0.299,0.587,0.114);
    vec2 dx = vec2(stepUV.x,0.0);
    vec2 dy = vec2(0.0,stepUV.y);
    float gx = dot(sceneColor(uv+dx)-sceneColor(uv-dx),weights);
    float gy = dot(sceneColor(uv+dy)-sceneColor(uv-dy),weights);
    float slope = min(abs(gx),abs(gy));
    if (slope>0.04) {
      vec2 along = normalize(vec2(-gy,gx))*stepUV*0.68;
      vec3 resolved = (sceneColor(uv+along)+sceneColor(uv-along))*0.5;
      c = mix(c,resolved,smoothstep(0.04,0.28,slope)*0.63);
    }
  }
  vec3 glow = vec3(0.0);
  if (bloomOn) {
    for (int i=-1;i<=1;i++) {
      for (int j=-1;j<=1;j++) {
        vec2 shift = vec2(float(i),float(j))*stepUV;
        glow = glow + halo(uv+shift*3.4)*0.018+halo(uv+shift*6.6)*0.006;
      }
    }
  }
  vec2 xy = uv*2.0-vec2(1.0);
  c = (c+glow)*(1.0-0.075*dot(xy,xy));
  vec3 film = c*(c*2.51+vec3(0.03))/(c*(c*2.43+vec3(0.59))+vec3(0.14));
  return vec4(pow(clamp(film,vec3(0.0),vec3(1.0)),vec3(0.454545)),1.0);
`;

// Both backends use the same std140 layout. Slots are padded to 256 bytes.
const blocks = `
layout(std140) uniform Camera { mat4 vp; mat4 light; vec4 eye; vec4 right; vec4 up; vec4 arena; } cam;
layout(std140) uniform ObjectData { mat4 model; mat4 inverseT; vec4 color; vec4 glow; vec4 uv; vec4 flags; vec4 surface; vec4 opts; vec4 cloth; vec4 hair; } obj;
`;
const head = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
export const glScene = {
  vs: head+blocks+`
layout(std140) uniform Rig { mat4 pose[32]; } rig;
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 tex;
layout(location=3) in vec4 color;
layout(location=4) in vec4 ids;
layout(location=5) in vec4 weights;
layout(location=6) in mat4 inst;
layout(location=10) in vec4 instanceColor;
out vec3 world, norm;
out vec4 tint;
out vec2 uv;
uniform bool shadowPass;
void main(){`+vertex+`
  world=wp.xyz;
  norm=worldN.xyz;
  tint=paint;
  uv=coords;
  gl_Position=(shadowPass ? cam.light : cam.vp)*wp;
  gl_Position.z+=obj.opts.z*gl_Position.w;
}`,
  fs: head+blocks+`
in vec3 world,norm;
in vec4 tint;
in vec2 uv;
uniform sampler2D albedo, fibers, skyline, detailMap;
vec3 relief(vec2 st){return texture(detailMap,st).rgb;}
vec3 panorama(vec3 d,float r){return textureLod(skyline,vec2(0.5+atan(d.x,-d.z)*0.63662,clamp(d.y*1.95+0.29,0.06,0.94)),1.0+r*4.0).rgb;}
uniform highp sampler2DShadow depthMap;
out vec4 frag;
vec4 sampleMap(vec2 p){return texture(albedo,p);}
vec3 fiber(vec2 p){return texture(fibers,p).xyz*2.0-1.0;}
float shadow(vec3 p){
  float r=0.78/cam.up.w;
  p.z-=0.00035;
  return 0.25*(texture(depthMap,p+vec3(r,r,0.0))+texture(depthMap,p+vec3(-r,r,0.0))+
               texture(depthMap,p+vec3(r,-r,0.0))+texture(depthMap,p+vec3(-r,-r,0.0)));
}
vec4 shade(){`+lighting+`}
void main(){frag=shade();}`,
  depth:head+'void main(){}',
  screen:head+`out vec2 uv;
void main(){uv=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(uv*2.0-1.0,0.0,1.0);}`,
  post:head+`
in vec2 uv;
uniform sampler2D sceneMap, glowMap;
uniform bool extract, bloomOn;
uniform vec2 stepUV;
out vec4 frag;
vec3 sceneColor(vec2 p){return texture(sceneMap,p).rgb;}
vec3 halo(vec2 p){return texture(glowMap,p).rgb;}
vec4 highpass(){`+bright+`}
vec4 composite(){`+finish+`}
void main(){frag=extract ? highpass() : composite();}`
};

function wg(body) {
  return body.replaceAll('dFdx(', 'dpdx(').replaceAll('dFdy(', 'dpdy(').replace(/\b(vec[234]|mat4|float|int) (\w+)\s*=/g,'var $2: $1 =')
    .replace(/\bvec([234])\b/g,'vec$1f').replace(/\bmat4\b/g,'mat4x4f')
    .replace(/\bfloat\b/g,'f32').replace(/\bint\b/g,'i32')
    .replace('i>>1','i>>1u');
}

export const gpuScene = `
struct Camera { vp:mat4x4f, light:mat4x4f, eye:vec4f, right:vec4f, up:vec4f, arena:vec4f }
struct Item { model:mat4x4f, inverseT:mat4x4f, color:vec4f, glow:vec4f, uv:vec4f, flags:vec4f, surface:vec4f, opts:vec4f, cloth:vec4f, hair:vec4f }
struct Rig { pose:array<mat4x4f,32> }
@group(0) @binding(0) var<uniform> cam:Camera;
@group(1) @binding(0) var<uniform> obj:Item;
@group(1) @binding(1) var<uniform> rig:Rig;
@group(2) @binding(0) var albedo:texture_2d<f32>;
@group(2) @binding(1) var texSampler:sampler;
@group(2) @binding(2) var detailMap:texture_2d<f32>;
fn relief(st:vec2f)->vec3f{return textureSample(detailMap,texSampler,st).rgb;}
@group(0) @binding(1) var depthMap:texture_depth_2d;
@group(0) @binding(2) var depthSampler:sampler_comparison;
@group(0) @binding(3) var fibers:texture_2d<f32>;
@group(0) @binding(4) var grassSampler:sampler;
@group(0) @binding(5) var skyline:texture_2d<f32>;
fn panorama(d:vec3f,r:f32)->vec3f{return textureSampleLevel(skyline,grassSampler,vec2f(0.5+atan2(d.x,-d.z)*0.63662,clamp(d.y*1.95+0.29,0.06,0.94)),1.0+r*4.0).rgb;}
struct Varyings {
  @builtin(position) clip:vec4f,
  @location(0) world:vec3f,
  @location(1) norm:vec3f,
  @location(2) uv:vec2f,
  @location(3) tint:vec4f
}
struct Input {
  @location(0) position:vec3f, @location(1) normal:vec3f,
  @location(2) tex:vec2f, @location(3) color:vec4f,
  @location(4) ids:vec4f, @location(5) weights:vec4f,
  @location(6) a:vec4f, @location(7) b:vec4f,
  @location(8) c:vec4f, @location(9) d:vec4f,
  @location(10) instanceColor:vec4f
}
fn transform(v:Input, isDepth:bool)->Varyings {
  let position=v.position; let normal=v.normal; let tex=v.tex; let color=v.color;
  let ids=v.ids; let weights=v.weights; let instanceColor=v.instanceColor;
  let inst=mat4x4f(v.a,v.b,v.c,v.d);
`+wg(vertex)+`
  var clip=cam.vp*wp;
  if(isDepth){clip=cam.light*wp;}
  clip.z=(clip.z+clip.w+obj.opts.z*clip.w)*0.5;
  return Varyings(clip,wp.xyz,worldN.xyz,coords,paint);
}
@vertex fn vertexMain(v:Input)->Varyings {return transform(v,false);}
@vertex fn depthMain(v:Input)->@builtin(position) vec4f {return transform(v,true).clip;}
fn sampleMap(p:vec2f)->vec4f{return textureSample(albedo,texSampler,p);}
fn fiber(p:vec2f)->vec3f{return textureSample(fibers,grassSampler,p).xyz*2.0-1.0;}
fn shadow(p:vec3f)->f32{
  let coord=vec2f(p.x,1.0-p.y);
  let r=0.78/cam.up.w; let z=p.z-0.00035;
  return 0.25*(textureSampleCompareLevel(depthMap,depthSampler,coord+vec2f(r,r),z)+
     textureSampleCompareLevel(depthMap,depthSampler,coord+vec2f(-r,r),z)+
     textureSampleCompareLevel(depthMap,depthSampler,coord+vec2f(r,-r),z)+
     textureSampleCompareLevel(depthMap,depthSampler,coord-vec2f(r,r),z));
}
@fragment fn fragmentMain(v:Varyings)->@location(0) vec4f {
  let world=v.world; let norm=v.norm; let uv=v.uv; let tint=v.tint;
`+wg(lighting)+`}`;

export const gpuPost = `
@group(0) @binding(0) var image:texture_2d<f32>;
@group(0) @binding(1) var bloom:texture_2d<f32>;
@group(0) @binding(2) var linearSampler:sampler;
struct Quad { @builtin(position) pos:vec4f, @location(0) uv:vec2f }
@vertex fn screen(@builtin(vertex_index) i:u32)->Quad {
  let xy=vec2f(f32((i<<1u)&2u),f32(i&2u));
  return Quad(vec4f(xy*2.0-vec2f(1.0),0.0,1.0),vec2f(xy.x,1.0-xy.y));
}
fn sceneColor(p:vec2f)->vec3f{return textureSampleLevel(image,linearSampler,p,0.0).rgb;}
fn halo(p:vec2f)->vec3f{return textureSampleLevel(bloom,linearSampler,p,0.0).rgb;}
@fragment fn downsample(v:Quad)->@location(0) vec4f { return textureSampleLevel(image,linearSampler,v.uv,0.0); }
@fragment fn extract(v:Quad)->@location(0) vec4f {
  let uv=v.uv; let stepUV=vec2f(1.0)/vec2f(textureDimensions(image));
`+wg(bright)+`}
@fragment fn composite(v:Quad)->@location(0) vec4f {
  let uv=v.uv; let stepUV=vec2f(1.0)/vec2f(textureDimensions(image));
  let bloomOn=textureDimensions(bloom).x>1u;
`+wg(finish)+`}`;
