import {athleteSurface,athleteLight} from './athlete-light.js';
import {sunGLSL} from '../sun.js';
import {BONES} from './draw-list.js';
// Material model shared by the two drivers. Shader bodies use only constructors,
// local declarations and arithmetic common to both languages.
const lighting = `
  vec4 pixel = sampleMap(uv);
  if (obj.flags.z == 2.0) { pixel = vec4(1.0,1.0,1.0,pixel.g); }
  vec3 pigment=pixel.rgb;
  if (obj.flags.z == 1.0) { pixel = vec4(pow(pixel.rgb,vec3(2.2)),pixel.a); }
  vec3 base = pixel.rgb * tint.rgb * obj.color.rgb;
  if(obj.flags.x>0.5 && obj.opts.w<0.5){
    base=pixel.rgb * obj.color.rgb;
    // The last two mask channels carry heel-to-toe distance and sole height.
    if(tint.g<0.13 && obj.flags.y==14.0){
      float z=tint.r;
      float h=tint.g;
      float cuff=1.0-smoothstep(0.094,0.11,h+0.046*smoothstep(0.45,0.98,z));
      float side=1.0-smoothstep(0.002,0.005,abs(h-0.032-z*0.057));
      float lace=step(0.42,z)*step(z,0.74)*smoothstep(0.059,0.083,h)*smoothstep(0.3,0.8,cos(z*92.0));
      vec3 panel=mix(vec3(0.012,0.036,0.076),vec3(0.035,0.35,0.49),side);
      panel=mix(panel,vec3(0.59,0.69,0.75),max(lace,1.0-smoothstep(0.016,0.022,h)));
      // Eyelets, thin welt stripe and a reinforced heel panel.
      float welt=1.0-smoothstep(0.001,0.003,abs(h-0.024));
      float heel=(1.0-smoothstep(0.08,0.21,z))*smoothstep(0.032,0.057,h);
      vec3 trim=vec3(0.02,0.58,0.56);
      panel=mix(panel,trim,0.74*max(heel,welt));
      base=mix(base,panel,cuff);
    }
  }
  float opacity = pixel.a * tint.a * obj.color.a;

  vec3 eye = normalize(cam.eye.xyz - world);
  vec3 n = normalize(norm);
  if (dot(n,eye)<0.0) { n = -n; }
  float mode = obj.flags.y;
  float matchLight=4.0*fract(cam.arena.z);
  float shortNet=step(7.5,cam.arena.w);
  float courtType=cam.arena.w-shortNet*8.0;
  // Build a tangent frame from the actual deformed surface, including UV seams.
  if((mode==7.0 || (mode==14.0 && obj.flags.w>0.0) || (mode==12.0 && obj.flags.w>=0.0 && cam.arena.z>.5)) && cam.right.w>0.0){
    vec3 dp1=dFdx(world);
    vec3 dp2=dFdy(world);
    vec2 st1=dFdx(uv);
    vec2 st2=dFdy(uv);
    vec3 u=cross(dp2,n);
    vec3 v=cross(n,dp1);
    vec3 tanU=u*st1.x+v*st2.x;
    vec3 tanV=u*st1.y+v*st2.y;
    float inv=1.0/sqrt(max(0.00000000000001,max(dot(tanU,tanU),dot(tanV,tanV))));
    vec2 bumpUV=uv;
    if(mode==12.0){bumpUV=uv*(4.0/3.0);}
    vec3 bump=relief(bumpUV)*2.0-vec3(1.0);
    if(mode==12.0){
      float orbital=1.0-smoothstep(.018,.035,abs(tint.g-1.700));
      bump=bump*(1.0-.84*orbital)*(1.0-step(.5,tint.r))*(1.0-step(.75,uv.y))*vec3(.69,-.69,1.0);
    }
    float detailWeight=1.0-smoothstep(3.0,12.0,length(cam.eye.xyz-world));
    if(mode==14.0){bump=bump*mix(.32,.048,clamp(-tint.b,0.0,1.0));}
    n=normalize(n+(tanU*bump.x+tanV*bump.y)*inv*mix(0.13,0.68,detailWeight));
  }
  ${athleteSurface}
  if(opacity<obj.glow.a){discard;}
  float scalp=0.0;
  if(mode==12.0){
    // One UV atlas per athlete. The material region travels with the skin.
    float part=tint.r;
    float height=tint.g;
    float side=abs(tint.b);
    float away=step(0.5,-obj.flags.w);
    if(part>8.5){
      vec2 strand=(uv-vec2(.75,0.0))*4.0;
      float w=(strand.x-.5)/max(.04,1.0-strand.y);
      float comb=.50+.24*sin(w*34.0+strand.y*1.1)+.26*sin(w*77.0-strand.y*.8);
      if(comb<.04+.26*strand.y){discard;}
      base=vec3(.028,.015,.008)*(.35+comb)*(.58+.42*strand.y);
    }else if(part<.5 && away<.5 && uv.y<.75){
      vec2 faceUV=uv*(4.0/3.0);
      float detail=1.0-smoothstep(1.8,4.0,length(cam.eye.xyz-world));
      float shade=1.0;
      float scruff=.5;
      if(detail>.001){
        vec3 pores=swatch(vec2(.752)+.246*fract(faceUV*5.2),.53);
        shade=shade+detail*(pores.b-.5)*.49;
        scruff=pores.b;
        n=normalize(n+detail*vec3(pores.r-.5,pores.g-.5,.0)*.20);
      }
      vec3 skin=base*vec3(.727,.593,.466)*shade;
      float stubble=(scruff-.50)*2.1;
      float jawline=height-.11*abs(faceUV.x-.5);
      float beard=(1.0-smoothstep(1.622,1.66,jawline)) * smoothstep(1.563,1.616,height);
      beard=beard*(1.0-smoothstep(.143,.212,abs(faceUV.x-.5)));
      float lips=length(vec2((faceUV.x-.5)*14.0,(height-1.638)*86.0));
      beard=beard*smoothstep(.53,1.44,lips);
      skin=skin*mix(vec3(1.0),vec3(.565,.584,.618)*(1.0+(scruff-.50)*1.45*detail),beard);
      // The forehead is sparse. Evaluate the hairline per fragment
      // to avoid projecting the triangles of the scalp onto the face.
      float temple=abs(faceUV.x-.506);
      float wave=.0012*sin(faceUV.x*123.0)+.00047*sin(faceUV.x*327.0);
      float hairY=1.761+.0029*smoothstep(.008,.066,temple)-.019*smoothstep(.061,.125,temple);
      float line=smoothstep(-.004,.005,height-hairY+wave+.005*stubble*detail);
      scalp=mix(smoothstep(.06,.91,tint.b),line,1.0-smoothstep(.095,.153,temple));
      base=mix(skin,vec3(.024,.013,.008)*(1.0+.44*stubble*detail),scalp);
    }else if(part<0.5){
      // Mask in the unwrapped facial island, so details follow every pose.
      vec2 face=(uv*2048.0-vec2(1024.0,538.0))/512.0;
      float cheek=abs(face.y-.5);
      float onHead=smoothstep(1.545,1.596,height+.098*away)*smoothstep(.20,.35,face.x)
        *(1.0-smoothstep(.94,.99,face.x))*(1.0-smoothstep(.36,.44,cheek));
      float jaw=smoothstep(.689,.761,face.x+.42*cheek);
      float lip=length(vec2((face.x-.729)*23.0,cheek*14.5));
      float moustache=(1.0-smoothstep(.070,.093,cheek))*smoothstep(.64,.682,face.x);
      float beard=onHead*max(jaw,moustache)*smoothstep(.57,1.05,lip)*(1.0-away);
      float nearSkin=1.0-smoothstep(1.9,5.6,length(cam.eye.xyz-world));
      float skinGrain=.5;
      vec3 complexion=base;
      if(onHead>.001 && nearSkin>.001){
        vec2 faceUV=vec2(.5,.75)+clamp(face,vec2(.01),vec2(.99))*.25;
        vec3 pigment=pow(swatch(faceUV,2.1*(1.0-nearSkin)),vec3(2.2));
        complexion=mix(complexion,pigment*vec3(.69,.60,.54),beard*.83*nearSkin*smoothstep(1.575,1.637,height));
        float freckles=away*onHead*(1.0-smoothstep(.61,.91,abs(face.x-.51)*2.0));
        complexion=mix(complexion,pigment*vec3(.85,.68,.63),freckles*.66*nearSkin);
        complexion=complexion*mix(vec3(1.0),vec3(.92,.64,.67),nearSkin*(1.0-smoothstep(.5,.95,lip)));
      }
      if(nearSkin>.01){
        vec2 grainUV=vec2(.752)+.246*fract(uv*8.0);
        vec3 grain=swatch(grainUV,1.3*(1.0-nearSkin));
        skinGrain=grain.b;
        vec3 axis=normalize(cross(n,vec3(.001,1.0,.021)));
        n=normalize(n+(axis*(grain.x-.5)+cross(n,axis)*(grain.y-.5))*nearSkin*(.31+.32*beard));
        complexion=complexion*(1.0+(skinGrain-.50)*(.43+.83*beard)*nearSkin);
      }
      base=complexion*mix(vec3(.72,.60,.55),vec3(.72,.67,.67),away);
    }else if(part<1.5){
      float closeUp=1.0-smoothstep(1.85,3.8,length(world-cam.eye.xyz));
      float fine=sin(2701.0*tint.b+230.0*tint.g+2.8*sin(191.0*tint.g)+sin(uv.y*315.0)*2.1);
      float fiber=.51+.29*fine+.20*sin(uv.x*2507.0+uv.y*1713.0);
      float root=closeUp*(1.0-smoothstep(.0,.005,tint.g));
      if(pixel.a<.39 || root>.64+.50*fiber){discard;}
      base=base*(1.0+closeUp*(fiber-.5)*.23);
      base=base*mix(vec3(.54,.44,.38),vec3(.68,.45,.32),away);
    }else if(part<2.5){
      float stripe=1.0-smoothstep(0.001,0.003,abs(height-.111));
      base=mix(base,vec3(.042,.10,.17),stripe);
    }else if(part<3.5){
      float iris=1.0-smoothstep(.07,.31,base.g);
      base=mix(base*vec3(.75,.78,.85),base*vec3(.27,.73,.60)+vec3(.011,.009,.007),iris);
    }else if(part>4.5 && part<5.5 && away<.5){
      base=vec3(.044,.018,.012);
    }else if(part<5.5){
      if(pixel.a<mix(.30,.57,step(4.5,part))){discard;}
      base=mix(vec3(.23,.144,.083),vec3(.044,.018,.010),smoothstep(.19,.82,pixel.a));
    }else{
      float fab=sin(uv.x*9021.0)*cos(uv.y*8940.0)*(1.0-smoothstep(.85,2.3,length(world-cam.eye.xyz)));
      vec3 ink=vec3(.009,.021,.054);
      vec3 contrast=mix(vec3(.94,.22,.038),vec3(.13,.96,.69),away);
      if(part<6.5){
        float panel=smoothstep(.15,.168,side)*smoothstep(1.13,1.24,height);
        float stripe=1.0-smoothstep(.002,.004,abs(height+side*.37-1.42+.088*away));
        vec3 jersey=mix(vec3(.034,.12,.29),vec3(.014,.35,.29),away);
        vec3 kit=mix(jersey,ink,panel*.67);
        kit=mix(kit,contrast,stripe);
        // Embroidered three-bar insignia on the chest.
        float yBadge=height-1.446+.091*away;
        float badge=abs(tint.b-.088-yBadge*.32);
        float mark=(1.0-smoothstep(.011,.013,abs(yBadge)))*(1.0-smoothstep(.012,.014,badge));
        kit=mix(kit,vec3(.95,.97,1.0),mark*(1.0-smoothstep(.002,.0035,abs(fract(badge*100.0+.5)-.5)*.01)));
        float edge=smoothstep(.225,.285,side);
        kit=mix(kit,ink,edge*.32);
        if(away<.5){
          float yoke=height-.42*side+.008*cos(36.0*side);
          float seam=1.0-smoothstep(.001,.0025,abs(yoke-1.304));
          float edgeBand=smoothstep(.286,.288,side)*(1.0-smoothstep(.290,.292,side));
          float mesh=.5+.5*cos(height*1910.0)*sin(1740.0*side);
          vec3 midnight=mix(vec3(.01,.023,.052),vec3(.017,.051,.098),smoothstep(1.302,1.309,yoke));
          kit=mix(midnight,vec3(.94,.31,.043),max(seam,edgeBand)*.9);
          kit=kit*(.95+.078*mesh);
          kit=mix(kit,vec3(.94,.94,.87),mark*(1.0-smoothstep(.002,.0035,abs(fract(badge*100.0+.5)-.5)*.01)));
        }
        base=kit*(.68+.46*base.g);
      }else{
        float hem=1.0-smoothstep(.002,.004,abs(height-.711-.046*away));
        base=mix(ink,contrast,hem*.7);
      }
      base=base*(1.0+.044*fab);
    }
    opacity=1.0;
  }
  vec3 lit = base;
  float q = cam.right.w;
  vec3 emission = obj.glow.rgb;
  if (obj.flags.w>0.5) { emission = emission * pixel.rgb; }
  if(mode==3.0 && q<.5){
    // Mobile low: a single Fresnel term and luminous edge preserve
    // depth cues without the full light, reflection and haze passes.
    float rim=smoothstep(.454,.499,abs(uv.x-.5));
    float angle=1.0-abs(dot(eye,n));
    float grazing=angle*angle*angle;
    vec3 pane=mix(vec3(.026,.11,.21),vec3(.39,.61,.77),rim+grazing*.39);
    return vec4(pane,.062+.19*grazing+.12*rim);
  }
  if(mode==15.0){
    // A dark silhouette survives a bright sky; the luminous felt remains
    // clear against the stands. The ball uses no full-screen outline pass.
    float edge=smoothstep(.22,.54,abs(dot(eye,n)));
    lit=mix(vec3(.006,.019,.042),base*(.74+.34*max(0.0,n.y)),edge);
    emission=emission*edge;
  } else if(mode==13.0){
    float gold=smoothstep(.42,.84,base.r);
    float evening=1.0-step(.5,abs(cam.arena.x-1.0));
    vec3 daylight=mix(vec3(.85,.74,.72),vec3(1.12,1.05,.94),step(1.5,cam.arena.x));
    lit=base*mix(daylight,vec3(.52,.61,.96),evening)+base*gold*(.18+evening*1.56);
    lit=lit*(.64+.36*smoothstep(.12,1.94,world.y));
  } else if(mode==10.0){
    float skylight=1.0-smoothstep(-13.15,-12.75,world.x);
    lit=base*mix(vec3(0.85,0.82,0.69),vec3(3.9,3.35,2.1),skylight);
    lit=lit*(0.66+0.34*smoothstep(0.0,4.0,world.y));
  } else if(mode==6.0){
    float dusk=smoothstep(15.0,23.0,world.y);
    vec3 zenith=mix(vec3(0.009,0.014,0.048),vec3(0.17,0.34,0.6),step(1.5,cam.arena.x));
    lit=mix(base,zenith,dusk);
    vec3 lastLight=mix(vec3(.58,.65,.88),vec3(1.09,1.08,1.03),step(1.5,cam.arena.x));
    lit=lit*mix(vec3(1.0),lastLight,matchLight);
  } else if (mode==5.0) {
    float flash=0.0;
    if(q>0.0 && cam.arena.y>.01){
      flash=pow(max(0.0,sin(cam.eye.w*3.1+floor(world.x*3.0)+floor(world.z*2.7))),48.0);
    }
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
    if(mode==11.0){
      float mineral=dot(base,vec3(0.26,0.6,0.14));
      base=base*vec3(0.88,0.77,0.64);
      metal=0.0;
      rough=0.62;
      if(q>0.0){
        vec3 pores=relief(uv)*2.0-vec3(1.0);
        float pool=smoothstep(-0.45,0.5,sin(world.x*1.72+sin(world.z))+0.55*sin(world.z*3.1)+mineral);
        rough=mix(0.71,0.22,pool)+0.13*abs(pores.x);
        base=base*(1.0-0.34*pool);
        n=normalize(n+vec3(pores.x,0.0,-pores.y)*mix(0.76,0.22,pool));
      }
    }
    if (mode == 2.0) {
      float paint=smoothstep(.13,.75,base.r);
      vec3 dye=mix(vec3(1.05,.85,.82),vec3(.98,.65,1.02),step(.5,cam.arena.x));
      if(cam.arena.x==2.0){dye=vec3(.92,.89,.49);}
      if(cam.arena.x<2.5){base=base*mix(dye,vec3(1.0),paint);}
      if(courtType==1.0){base=mix(base,vec3(.039,.075,.32)*(.64+base.b),1.0-paint);}
      if(courtType==2.0){base=mix(base,vec3(.036,.31,.32)*(.58+base.g),1.0-paint);}
      if(courtType==3.0){base=mix(base,vec3(.068,.135,.21)*(.68+base.b),1.0-paint);}
      if(courtType==4.0){base=mix(base,vec3(.038,.19,.092)*(.67+base.g),1.0-paint);}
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
    vec3 sun=vec3(0.0,1.0,0.0);
    ${sunGLSL}
    float visibility = 1.0;
    if (obj.opts.x>0.5 && q>0.0) {
      vec4 clip = cam.light * vec4(world+n*0.014,1.0);
      vec3 p = clip.xyz/clip.w*0.5+vec3(0.5);
      if (max(abs(p.x-0.5),abs(p.y-0.5))<0.499) { visibility = shadow(p); }
    }
    float nv = clamp(dot(n,eye),0.0,1.0);
    float fres = pow(1.0-nv,4.0);
    vec3 refl = reflect(-eye,n);
    vec3 sky=mix(vec3(.045,.054,.083),vec3(.29,.38,.53),.5+.5*n.y);
    float diffuse=max(0.0,dot(n,sun))*visibility;
    vec3 radiance=sky;
    vec3 gloss=vec3(0.0);
    if(cam.arena.x<2.5){
      float sea=step(1.5,cam.arena.x);
      float night=1.0-step(.5,abs(cam.arena.x-1.0));
      vec3 key=mix(vec3(3.42,1.67,.68),vec3(2.42,2.13,1.66),sea);
      vec3 fill=mix(vec3(.72,.79,1.04),vec3(1.08,1.20,1.25),sea);
      float sunlight=1.0;
      if(night<.5){
        // Trace the incident ray up to the west colonnade. Its overhead
        // strips and wide support beams remain soft at playing distances.
        float run=world.x+12.0;
        float heightAtWall=world.y+run*sun.y/(-sun.x);
        float atWall=world.z+run*sun.z/(-sun.x);
        float top=1.0-smoothstep(3.78,4.14,heightAtWall);
        float pillar=abs(fract(atWall*.25+.5)-.5)*4.0;
        float col=1.0-smoothstep(.04,.31,pillar);
        float roofX=world.x+(6.37-world.y)*sun.x/sun.y;
        float roofZ=world.z+(6.37-world.y)*sun.z/sun.y;
        float roof=(1.0-smoothstep(1.12,1.51,abs(roofX+10.57)))*(1.0-smoothstep(13.9,14.4,abs(roofZ)));
        float slat=1.0-smoothstep(.065,.265,abs(fract(roofZ*2.0+.5)-.5));
        float rail=1.0-smoothstep(.04,.21,abs(abs(roofX+10.57)-1.07));
        // Only the upper rails block a sunset ray between the two
        // strips of glass along the gallery's horizontal transom.
        float slot=smoothstep(2.78,2.99,heightAtWall)*(1.0-smoothstep(3.35,3.54,heightAtWall));
        top=top*(1.0-.52*slot);
        float structure=max(top,max(col*(1.0-smoothstep(6.15,6.42,heightAtWall)),roof*max(rail,slat*.72)));
        sunlight=1.0-.82*structure*(1.0-smoothstep(15.7,16.25,abs(atWall)))*step(0.0,run);
        radiance=sky*fill+key*diffuse*sunlight+vec3(.18,.12,.08)*max(0.0,n.x);
        gloss=key*visibility*sunlight*pow(max(0.0,dot(refl,sun)),32.0)*.38;
      }else{
        // Night court. Two banks of spots overlap near the service line.
        vec2 pool=world.xz-vec2(sign(world.x)*2.65,sign(world.z)*5.25);
        float focus=.62+.55*exp(-dot(pool,pool)*.11);
        radiance=sky*vec3(.46,.51,.76)+vec3(.74,.87,1.28)*diffuse*focus;
        radiance=radiance+vec3(.42,.24,.14)*max(0.0,-n.x);
      }
      if(mode==2.0){
        float boundary=min(5.0-abs(world.x),10.0-abs(world.z));
        float occlusion=.68+.32*smoothstep(0.0,1.22,boundary);
        float cordShade=.82+.18*smoothstep(0.0,.38,abs(world.z));
        radiance=radiance*occlusion*cordShade;
        emission=emission*mix(.44,.67,night);
      }
      if(mode==11.0){
        vec2 slab=world.xz*vec2(.72,1.13);
        slab.x=slab.x+fract(floor(slab.y)*.5);
        vec2 grout=abs(fract(slab)-vec2(.5));
        float joint=smoothstep(.482,.5,max(grout.x,grout.y));
        float tile=fract(sin(dot(floor(slab),vec2(17.23,64.7)))*3512.0);
        vec3 pigment=mix(vec3(.88,.70,.58),vec3(1.18,1.09,.92),sea);
        base=base*mix(pigment,vec3(.12,.17,.31),night)*(.81+.29*tile)*(1.0-.46*joint);
        rough=clamp(rough+.24*joint-.14*night,.12,.94);
      }
    }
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
      radiance=vec3(0.19,0.28,0.41)+vec3(3.55,2.35,1.14)*sunlight;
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
    }else if (q>1.5 && cam.arena.x==1.0) {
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
    } else if(cam.arena.x==1.0) { radiance = radiance + vec3(.12,.15,.22); }
    // Ease from low sun towards the court lamps in Miami, warm the
    // pavilion and morning court, and raise the Dubai floodlight flux.
    vec3 lateTint=mix(vec3(.71,.81,1.03),vec3(1.10,1.045,.95),step(1.5,cam.arena.x));
    if(cam.arena.x==1.0){lateTint=vec3(1.08,1.11,1.16);}
    radiance=radiance*mix(vec3(1.0),lateTint,matchLight);
    if(cam.arena.x==0.0){
      radiance=radiance+vec3(.09,.13,.22)*matchLight*max(0.0,n.y);
    }
    if(q>0.0 && world.y<9.0){
      // Three layers at 0.65/3.65/6.65 m. Half-texel inset prevents
      // bilinear samples from leaking into adjacent layers.
      float level=clamp((world.y-0.65)/3.0,0.0,2.0);
      float layer=min(floor(level),1.0);
      vec2 grid=clamp(world.xz/1.5+vec2(8.0,12.0),vec2(0.0),vec2(16.0,24.0));
      vec2 st=(grid+vec2(0.5,0.5+25.0*layer))/vec2(17.0,75.0);
      vec3 bounce=mix(probe(st),probe(st+vec2(0.0,1.0/3.0)),level-layer);
      float shade=1.0;
      if(mode==2.0){
        for(int a=0;a<4;a++){
          vec4 foot=cam.athletes[a];
          vec2 offset=world.xz-foot.xy;
          shade=shade-0.31*foot.w*exp(-dot(offset,offset)*2.65-foot.z*3.0);
        }
      }
      radiance=(radiance+bounce*(1.26-0.66*n.y))*max(0.38,shade);
    }
    if(courtType>0.0){
      // Coloured fill belongs to the architecture. Avoid tinting faces,
      // kit and the service lines with the same saturation as the apron.
      vec3 fill=vec3(1.0);
      if(courtType==1.0){
        fill=mix(vec3(1.2,.56,1.52),vec3(.41,1.11,1.39),smoothstep(-5.0,5.0,world.x));
        if(mode==11.0 || mode==2.0){
          float border=abs(abs(world.x)-5.0)+max(0.0,abs(world.z)-10.0);
          emission=emission+fill*(1.0-smoothstep(0.0,.62,border))*.26;
        }
      }else if(courtType==2.0){
        fill=vec3(1.23,1.08,.88);
        if(mode==11.0){base=mix(base,vec3(.65,.44,.23),.74);rough=.96;}
      }else if(courtType==3.0){
        fill=vec3(.74,.87,1.21);
      }else{
        fill=vec3(.79,1.07,.88);
        if(q>0.0 && (mode==2.0 || mode==11.0)){
          vec2 sunPatch=world.xz*.84;
          float leaves=sin(sunPatch.x+sin(sunPatch.y*2.15))+cos(sunPatch.y-sunPatch.x*1.25);
          fill=fill*(.86+.21*smoothstep(-1.0,1.4,leaves));
        }
      }
      radiance=radiance*mix(fill,vec3(1.0),obj.flags.x*.82);
    }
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
      if(mode==3.0 || mode==11.0){
        float lattice=abs(fract(winY/0.875+0.19)-0.5);
        float crossbar=abs(fract(winZ/0.687)-0.5);
        env=env*(0.5+0.5*smoothstep(0.01,0.10,min(lattice,crossbar)));
        if(mode==11.0){
          float endRun=(22.0-world.z*sign(refl.z))/max(0.01,abs(refl.z));
          float xHit=world.x+endRun*refl.x;
          float yHit=world.y+endRun*refl.y;
          float endBay=abs(fract(xHit/4.4)-0.5)*4.4;
          float endLight=(1.0-smoothstep(1.43,1.91,length(vec2(endBay,max(0.0,yHit-9.02)))))*smoothstep(1.8,2.4,yHit);
          env=env+vec3(1.0,0.83,0.58)*endLight*step(abs(xHit),13.2);
          env=env*(1.0+1.6*(1.0-rough));
        }
      }
      led=vec3(0.73,0.58,0.35);
    }
    if(cam.arena.x<2.5 && (mode==3.0 || mode==11.0 || metal>.25)){
      // Nearest reflected wall of the rectangular clubhouse. Columns,
      // cornices and window centres use the same metre grid as the mesh.
      vec2 travel=(vec2(12.0,16.0)-world.xz*sign(refl.xz))/max(abs(refl.xz),vec2(.001));
      float path=max(0.0,min(travel.x,travel.y));
      vec3 hit=world+path*refl;
      float bay=mix(hit.z,hit.x,step(travel.y,travel.x));
      float pier=abs(fract(bay*.25+.5)-.5)*4.0;
      float blur=.055+rough*.36+min(path*.0025,.13);
      float glazing=smoothstep(.15,.15+blur,pier)*smoothstep(.38,.72,hit.y);
      float moulding=1.0-smoothstep(.025,.025+blur,abs(hit.y-3.70));
      float night=1.0-step(.5,abs(cam.arena.x-1.0));
      led=mix(vec3(1.0,.62,.34),vec3(.16,.76,1.0),night);
      vec3 room=mix(vec3(.43,.26,.16),vec3(.044,.075,.105),glazing);
      float lamp=1.0-smoothstep(.015,.095+blur,abs(pier-.19));
      room=room+vec3(1.0,.62,.21)*lamp*(1.0-smoothstep(.27,.53,abs(hit.y-2.2)))*1.75;
      room=room+led*moulding*(1.42+night*1.95);
      env=mix(room,env,smoothstep(3.86,4.16,hit.y));
      if(mode==11.0){env=env*(1.0+1.6*(1.0-rough));}
    }
    if(mode==11.0){
      // Contact darkening at the foot of the enclosure and the terrace.
      float edgeDist=abs(max(abs(world.x)-5.0,abs(world.z)-10.0));
      float sideDist=min(11.64-abs(world.x),14.93-abs(world.z));
      float edgeOcclusion=.67+.33*smoothstep(.0,.48,edgeDist);
      if(cam.arena.x<2.5){edgeOcclusion=edgeOcclusion*(.59+.41*smoothstep(.0,1.28,sideDist));}
      radiance=radiance*edgeOcclusion;
      env=env*edgeOcclusion;
    }
    vec3 f0 = mix(vec3(0.035),base,metal);
    lit = base*radiance*(1.0-0.7*metal) + env*(f0+vec3(fres*0.36))*(1.0-rough*0.79) + gloss*(f0+vec3(0.23));
    if(obj.flags.x>0.5 || mode==8.0){
      // Cloth is diffuse. Prevent glass highlights and the hall's window
      // reflection from bleeding onto the players' shorts and jerseys.
      vec3 soft=min(vec3(1.84),radiance*0.74+vec3(0.22,0.24,0.29));
      lit=base*soft+0.006*gloss+base*env*0.035;
      if(mode==12.0){
        // Broad key through the side windows, cool court bounce and a
        // narrow source behind the subject. Preserve local occlusion.
        vec3 keyDir=normalize(vec3(-.78,.74,.56));
        vec3 backDir=normalize(vec3(.88,.52,-.72));
        float cosine=dot(n,keyDir);
        float key=max(0.0,cosine);
        float fillLight=clamp(.42+.51*n.y,0.0,1.0);
        float edgeLight=pow(1.0-nv,2.35)*max(0.0,dot(n,backDir));
        float hd=clamp(dot(n,normalize(eye+keyDir)),0.0,1.0);
        vec3 ambient=vec3(.128,.152,.196)+vec3(.19,.235,.30)*fillLight+.115*soft;
        vec3 lamp=vec3(1.42,1.25,1.06);
        lit=(base*(ambient+key*lamp)+vec3(.22,.32,.49)*edgeLight)*tint.a;
        if(tint.r<.5){
          vec3 wrap=clamp((vec3(cosine)+vec3(.36,.18,.11))/vec3(1.36,1.18,1.11),vec3(0.0),vec3(1.0));
          float skinAO=tint.a*tint.a;
          if(obj.flags.w>=0.0 && uv.y<.75){skinAO=mix(skinAO,tint.a,.33);}
          float sheen=.057*pow(hd,24.0)+.084*pow(hd,116.0);
          float detail=1.0-smoothstep(2.0,6.0,length(cam.eye.xyz-world));
          float luma=dot(base,vec3(.42,.42,.16));
          float oily=smoothstep(.078,.34,luma);
          lit=base*(ambient+lamp*wrap)*mix(tint.a,skinAO,.52);
          lit=lit+sheen*vec3(1.0,.91,.8)*detail*oily*tint.a;
          lit=lit+edgeLight*vec3(.55,.38,.29)*tint.a;
          if(obj.flags.w>=0.0 && uv.y<.75){
            lit=mix(lit,base*(ambient+key*lamp)*tint.a,scalp*.97);
          }
        }else if(tint.r<1.5 || tint.r>8.5){
          float silk=pow(max(0.0,dot(n,normalize(eye+backDir))),13.0);
          float highlight=pow(hd,16.0)*.012+.023*silk;
          lit=base*(ambient+lamp*key)*tint.a+vec3(.97,.82,.71)*(highlight+.13*edgeLight)*tint.a;
        }else if(tint.r>2.5 && tint.r<3.5){
          // A separate corneal catchlight and horizon reflection sit over
          // the iris. The eye texture moves independently of the lids.
          float glint=pow(max(0.0,dot(n,normalize(eye+vec3(-.45,.54,.79)))),205.0);
          vec2 irisUV=(uv-vec2(.75,.5))*4.0;
          vec2 center=mix(vec2(.292,.709),vec2(.709,.292),step(.5,irisUV.x));
          if(obj.flags.w>=0.0){center=mix(vec2(.292,.709),vec2(.709,.292),step(0.0,tint.b));}
          vec2 d=(irisUV-center)/.12;
          float radius=length(d);
          float angle=atan(d.y,d.x);
          float underLid=.36+.64*smoothstep(-.64,.26,d.y);
          float lines=.82+.135*cos(angle*41.0+radius*8.0)+.095*cos(angle*71.0+radius*5.0);
          vec3 hazel=mix(vec3(.215,.12,.046),vec3(.115,.118,.053),step(.5,-obj.flags.w));
          vec3 iris=hazel*lines*(.67-.29*d.y)*(1.0-.82*smoothstep(.72,.99,radius));
          iris=mix(vec3(.005,.003,.003),iris,smoothstep(.39,.48,radius));
          vec3 sclera=base*vec3(.38,.345,.33);
          if(obj.flags.w>=0.0){
            sclera=vec3(.27,.251,.226)*(1.0-.65*smoothstep(1.1,2.4,radius));
          }
          float sparkle=1.0-smoothstep(.064,.154,length(d+vec2(.29,.34)));
          if(obj.flags.w>=0.0){
            sparkle=1.0-smoothstep(.06,.21,length(d+vec2(.31,.27)));
            sparkle=sparkle+.31*(1.0-smoothstep(.01,.12,length(d-vec2(.47,.08))));
            float meniscus=1.0-smoothstep(.0001,.00065,abs(tint.g-1.6971));
            sparkle=sparkle+meniscus*.061;
          }
          lit=mix(iris,sclera,smoothstep(.97,1.08,radius))*tint.a*underLid;
          lit=lit+vec3(.75,.86,1.0)*(.46*sparkle+.14*glint+.026*(1.0-smoothstep(-.7,0.0,d.y)));
        }else if(tint.r>5.5){
          lit=lit+base*.125*pow(hd,8.0)+vec3(.045,.065,.09)*pow(1.0-nv,3.0)*tint.a;
        }
      }
    }
    if (mode == 3.0) {
      float rim = smoothstep(0.45,0.5,abs(uv.x-0.5));
      // Reflect the high strips above the spectator stands at grazing angles.
      float strip=1.0-smoothstep(0.002,0.018,abs(refl.y-0.18));
      float grill=0.68+0.32*cos(refl.x*62.0+refl.z*32.0);
      env=env+led*strip*grill*0.46;
      // Intersect the reflected view ray with the playing surface. The
      // markings follow the camera without an extra reflection target.
      if(q>0.0 && refl.y< -0.02){
        float runFloor=world.y/(-refl.y);
        vec2 court=abs(world.xz+runFloor*refl.xz);
        float mask=(1.0-smoothstep(4.96,5.04,court.x))*(1.0-smoothstep(9.9,10.1,court.y));
        float distanceLine=min(abs(court.y-6.95),court.x+max(0.0,court.y-6.95));
        float mark=1.0-smoothstep(0.014,0.041+runFloor*0.003,distanceLine);
        vec3 blue=mix(vec3(0.035,0.30,0.52),vec3(0.035,0.39,0.38),step(2.5,cam.arena.x));
        env=mix(env,blue+vec3(0.50)*mark,mask*0.58);
      }
      if(q>1.0 && world.z*refl.z< -0.01){
        float netRun=-world.z/refl.z;
        float netX=abs(world.x+refl.x*netRun);
        float rail=abs(world.y+refl.y*netRun-(.88+.0016*netX*netX)*(1.0-.2*shortNet));
        env=env+led*(1.0-smoothstep(0.01,0.052,rail))*0.26*step(netX,5.0);
      }
      lit = env*(0.76+fres*0.46) + gloss + vec3(0.05,0.22,0.30)*rim;
      opacity = 0.058+0.30*fres+0.06*rim+0.11*min(1.0,length(gloss));
      if(obj.cloth.w>0.0 && q>0.0){
        float age=.36-obj.cloth.w;
        float distWave=length(world-obj.cloth.xyz);
        float waveFront=1.0-smoothstep(.04,.44,abs(distWave-age*5.8));
        float amp=waveFront*obj.cloth.w*2.6;
        lit=lit+vec3(.27,.78,1.0)*amp*(.67+.33*cos(distWave*39.0-age*137.0));
        opacity=opacity+.21*amp;
      }
    }
    if(obj.flags.x>0.5){lit=lit+vec3(.028,.030,.037)*fres+base*.08;}
    ${athleteLight}
  }
  if(obj.surface.z<=0.0 && abs(obj.surface.w)>4.0) {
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
    // Clip the view segment to the sunlit slab between sill and arch.
    // Integrate the periodic window field analytically (two harmonics).
    // No temporal jitter or regularly spaced slices on grazing camera rays.
    float slope=eye.y+0.5*eye.x;
    float invSlope=1.0/mix(slope,0.0001,1.0-step(0.0001,abs(slope)));
    float startHeight=world.y+(world.x+13.2)*0.5;
    float a0=(2.05-startHeight)*invSlope;
    float a1=(10.22-startHeight)*invSlope;
    float lo=clamp(min(a0,a1),0.0,dist);
    float hi=clamp(max(a0,a1),0.0,dist);
    vec3 midRay=world+eye*(0.5*(lo+hi));
    float phaseZ=(midRay.z-0.58*(midRay.x+13.2))*1.427997;
    float span=max(0.001,abs(eye.z-0.58*eye.x)*0.713998*(hi-lo));
    float gate=0.63-0.51*cos(phaseZ)*sin(span)/span;
    if(q>0.0){gate=gate-0.12*cos(phaseZ*2.0)*sin(2.0*span)/(2.0*span);}
    float toward=pow(max(0.0,dot(eye,normalize(vec3(1.0,-0.5,0.58)))),5.0);
    float depth=max(0.0,hi-lo)*max(0.0,gate)*(1.0-smoothstep(12.9,14.4,abs(midRay.x)));
    float scatter=1.0-exp(-depth*(0.0065+0.032*toward));
    lit=lit*exp(-0.0028*dist)+vec3(1.0,0.64,0.31)*scatter;
    fog=fog*0.49;
  }else if(mode>0.0 && mode!=6.0 && q>0.0){
    float sunset=1.0-step(0.5,cam.arena.x);
    vec3 mist=mix(vec3(0.14,0.25,0.54),vec3(0.95,0.33,0.13),sunset);
    float horizon=1.0-smoothstep(0.03,0.42,abs(eye.y));
    if(cam.arena.x==2.0){mist=vec3(.61,.76,.81);}
    float glow=pow(max(0.0,dot(eye,normalize(vec3(1.0,-.37,.7)))),6.0);
    float depth=smoothstep(5.0,39.0,dist)*horizon;
    lit=mix(lit,mist,depth*(.068+sunset*glow*.19));
    fog=fog*.53;
  }
  if(cam.arena.z>.5 && (mode==8.0 || obj.flags.x>.5) && abs(obj.surface.w)<4.0){opacity=0.0;}
  return vec4(mix(lit,vec3(0.022,0.038,0.088),fog)+emission,opacity);
`;

const vertex = `
  vec4 pos = vec4(position,1.0);
  vec4 localN = vec4(normal,0.0);
  if (obj.flags.x>0.5) {
    mat4 a0 = rig.pose[int(ids.x)];
    mat4 a1 = rig.pose[int(ids.y)];
    mat4 a2 = rig.pose[int(ids.z)];
    mat4 a3 = rig.pose[int(ids.w)];
    if(obj.flags.y==12.0 || (obj.flags.y==14.0 && cam.right.w>0.0)){
      // Blend rigid motion without narrowing a wrist when the forearm
      // twists. Match signs to the most influential bone before summing.
      vec4 refQ = a0[0];
      if(weights.y>weights.x){refQ=a1[0];}
      if(weights.z>max(weights.x,weights.y)){refQ=a2[0];}
      if(weights.w>max(weights.z,max(weights.x,weights.y))){refQ=a3[0];}
      vec4 dots = vec4(dot(refQ,a0[0]),dot(refQ,a1[0]),dot(refQ,a2[0]),dot(refQ,a3[0]));
      vec4 wt = weights*(step(vec4(0.0),dots)*2.0-vec4(1.0));
      vec4 realQ = a0[0]*wt.x+a1[0]*wt.y+a2[0]*wt.z+a3[0]*wt.w;
      vec4 dualQ = a0[1]*wt.x+a1[1]*wt.y+a2[1]*wt.z+a3[1]*wt.w;
      float invLen = 1.0/max(0.00001,length(realQ));
      realQ=realQ*invLen;
      dualQ=dualQ*invLen;
      vec3 r = realQ.xyz;
      vec3 translation = 2.0*(realQ.w*dualQ.xyz-dualQ.w*r+cross(r,dualQ.xyz));
      vec3 rest=position;
      if(obj.flags.y==14.0){rest=position*a0[2].x;}
      // Facial motion is local to the cranium before skin deformation.
      // UV scale is unused by this atlas. Its lanes carry expression and
      // effort independently of left/right gaze in the scroll pair.
      if(obj.flags.y==12.0 && position.y>1.49 && position.z>.09 && (color.z==0.0 || color.z==4.0 || (color.z==5.0 && obj.flags.w>=0.0))){
        float female=step(.5,-obj.flags.w);
        float mouthY=position.y-1.631+.09*female;
        mouthY=mouthY-.006*(1.0-female);
        float cheekX=abs(position.x);
        float cheekLift=obj.uv.x*(1.0+.12*sign(position.x));
        float corner=1.0-smoothstep(.003,.026,length(vec2(cheekX-.027,mouthY)));
        float cheek=1.0-smoothstep(.0,.034,length(vec2(cheekX-.041,mouthY-.029)));
        float brow=1.0-smoothstep(.005,.021,abs(mouthY-.085));
        float browMove=.0015*cheekLift-.0022*obj.uv.y;
        browMove=browMove-(1.0-female)*.0023*(1.0-smoothstep(.025,.051,cheekX));
        rest.y=rest.y+cheekLift*((.0031+.002*(1.0-female))*corner+.0017*cheek)+brow*browMove;
        rest.x=rest.x+.0018*sign(position.x)*corner*cheekLift;
        rest.z=rest.z+.0017*cheekLift*(cheek-corner);
      }
      if(obj.flags.y==12.0 && (color.z==0.0 || color.z==5.0) && color.x!=0.0){
        float blinkTime=4.31*fract((cam.eye.w+obj.flags.w*.49)/4.31);
        float blink=smoothstep(.0,.065,blinkTime)*(1.0-smoothstep(.081,.182,blinkTime));
        // Keep the eye on the ball through the contact window.
        blink=blink*(1.0-smoothstep(.22,.48,obj.uv.y));
        blink=mix(clamp(.073-obj.uv.w*.26+.078*obj.uv.y,0.0,.27),1.0,blink);
        rest.y=rest.y+color.x*blink;
        rest.z=rest.z+abs(color.x)*blink*.25;
      }
      pos=vec4(rest+2.0*cross(r,cross(r,rest)+realQ.w*rest)+translation,1.0);
      localN=vec4(normal+2.0*cross(r,cross(r,normal)+realQ.w*normal),0.0);
    }else{
      mat4 skin = a0*weights.x+a1*weights.y+a2*weights.z+a3*weights.w;
      pos = skin*pos;
      localN = skin*localN;
    }
  }
  vec4 wp = obj.model * inst * pos;
  if (obj.flags.x>0.5) {
    float wave = 0.79+0.21*sin(obj.cloth.w+position.y*35.0+position.x*16.0);
    float textile=abs(color.x);
    if(obj.flags.y==14.0 && color.x>1.5){textile=0.0;}
    if(obj.flags.y==12.0 && (color.z==0.0 || color.z==1.0 || color.z==5.0)){textile=0.0;}
    vec3 travel=obj.cloth.xyz*wave;
    if(color.x<0.0){travel=travel*0.53;}
    if(cam.right.w>0.0 && textile>0.001){
      float bias=sin(position.x*14.0+position.z*7.0);
      float pleat=sin(position.y*73.0+position.x*26.0+obj.cloth.w);
      float tension=obj.hair.w*bias;
      float wrinkle=0.11*pleat*length(travel)+tension*0.46;
      vec3 clothN=(obj.inverseT*localN).xyz;
      travel=travel+clothN*wrinkle+vec3(0.0,tension*0.4,0.0);
    }
    float looseHair=max(0.0,color.y);
    if(obj.flags.y==12.0 && obj.flags.w>=0.0){looseHair=0.0;}
    wp = wp + vec4(travel*textile+obj.hair.xyz*looseHair,0.0);
    if(obj.flags.y!=14.0 && color.y<0.0 && cam.right.w>0.0){
      // Restore up to 9 mm of volume when linear skinning collapses
      // normals on the inside of a bend. Rigid hands and shoes stay pinned.
      vec3 axisN=(obj.inverseT*localN).xyz;
      float compression=clamp(1.0-length(localN.xyz),0.0,0.6);
      wp=wp+vec4(axisN/max(0.0001,length(axisN))*(-color.y*compression*0.015),0.0);
    }
  }
  if (obj.surface.z<=0.0 && abs(obj.surface.w)>4.0) {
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
    wp.z=wp.z+tex.y*sway*(0.032+cheer*0.11);
    wp.y=wp.y+tex.y*(wave*0.024+cheer*0.34);
    wp.x=wp.x+tex.y*sin(cam.eye.w*3.0+wp.z)*0.043;
  }
  if (obj.surface.z>0.0) {
    wp = wp + vec4(cam.right.xyz*(tex.x-0.5)*obj.surface.z + cam.up.xyz*(tex.y-0.5)*obj.surface.w,0.0);
  }
  vec4 worldN = obj.inverseT*inst*localN;
  vec4 paint = instanceColor*mix(vec4(1.0),color,obj.opts.w);
  if(obj.flags.x>0.5 && obj.opts.w<0.5){paint=vec4(color.z,color.w,abs(color.x),1.0);}
  if(obj.flags.y==14.0 && color.x>1.5){paint.b=2.0-color.x;}
  if(obj.flags.y==12.0){
    paint=vec4(color.z,position.y,position.x,color.w);
    if(color.z==1.0){paint.y=color.x;}
    if(color.z==0.0 && obj.flags.w>=0.0){paint.z=color.y;}
  }
  vec2 coords = tex*obj.uv.xy+obj.uv.zw;
  if(obj.flags.y==5.0){
    coords=instanceColor.xy+tex*vec2(.125,.25);
    paint=vec4(vec3(instanceColor.z),1.0);
  }
  if(obj.flags.y==14.0){coords=tex;}
  if(obj.flags.y==12.0){
    coords=tex;
    if(color.z==3.0){
      // Front eye UVs span about 4.5 atlas units per metre and the
      // two islands have opposite tilts. Preserve the sclera at the edges.
      float slope=sign(position.x)*.006;
      coords=tex+vec2(-.049*obj.uv.z+slope*obj.uv.w,.049*obj.uv.w+slope*obj.uv.z);
    }
  }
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
  if(portrait){
    // Coverage is zero on the focused player, one on the court.
    // Exclude the silhouette from each tap to keep hair and ears crisp.
    float coverage=sceneSample(uv).a;
    if(coverage>.001){
      vec3 sum=vec3(0.0);
      float total=0.0;
      vec2 dir=vec2(1.0,0.0);
      for(int tap=0;tap<23;tap++){
        float radius=sqrt((float(tap)+.5)/23.0)*clamp(.009/stepUV.y,3.8,11.0);
        vec4 sampleValue=sceneSample(uv+stepUV*dir*radius);
        float weight=smoothstep(.72,.99,sampleValue.a);
        sum=sum+weight*sampleValue.rgb;
        total=total+weight;
        dir=vec2(-.73737*dir.x-.67549*dir.y,.67549*dir.x-.73737*dir.y);
      }
      vec3 blurred=sum/max(total,.001);
      c=mix(c,blurred*.47,smoothstep(.18,.96,coverage)*step(.5,total));
    }
  }
  vec3 glow = vec3(0.0);
  if (bloomOn) {
    for (int i=-1;i<=1;i++) {
      for (int j=-1;j<=1;j++) {
        vec2 shift = vec2(float(i),float(j))*stepUV;
        glow = glow + halo(uv+shift*3.4)*0.015+halo(uv+shift*10.4)*0.007;
      }
    }
  }
  vec2 xy = uv*2.0-vec2(1.0);
  c = (c+glow)*(1.0-0.055*dot(xy,xy));
  // Soft highlight desaturation and split toning in scene-linear light.
  float luma=dot(c,vec3(0.2126,0.7152,0.0722));
  c=mix(c,vec3(luma),0.23*smoothstep(0.78,3.8,luma));
  c=c*mix(vec3(0.94,1.0,1.075),vec3(1.044,1.01,0.96),smoothstep(0.025,0.67,luma));
  vec3 film = c*(c*2.51+vec3(0.03))/(c*(c*2.43+vec3(0.59))+vec3(0.14));
  return vec4(pow(clamp(film,vec3(0.0),vec3(1.0)),vec3(0.454545)),1.0);
`;

// Both backends use the same std140 layout. Slots are padded to 256 bytes.
const blocks = `
layout(std140) uniform Camera { mat4 vp; mat4 light; vec4 eye; vec4 right; vec4 up; vec4 arena; vec4 athletes[4]; } cam;
layout(std140) uniform ObjectData { mat4 model; mat4 inverseT; vec4 color; vec4 glow; vec4 uv; vec4 flags; vec4 surface; vec4 opts; vec4 cloth; vec4 hair; } obj;
`;
const head = '#version 300 es\nprecision highp float;\nprecision highp int;\n';
export const glScene = {
  vs: head+blocks+`
layout(std140) uniform Rig { mat4 pose[${BONES}]; } rig;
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
uniform sampler2D albedo, fibers, skyline, detailMap, indirect, complexions;
vec3 eyelid(vec2 st){return textureLod(complexions,st,2.1).rgb;}
vec3 complexionMap(vec2 st){return texture(complexions,st).rgb;}
vec3 probe(vec2 st){return textureLod(indirect,st,0.0).rgb;}
vec3 relief(vec2 st){return texture(detailMap,st).rgb;}
vec3 panorama(vec3 d,float r){return textureLod(skyline,vec2(0.5+atan(d.x,-d.z)*0.63662,clamp(d.y*1.95+0.29,0.06,0.94)),1.0+r*4.0).rgb;}
uniform highp sampler2DShadow depthMap;
out vec4 frag;
vec3 swatch(vec2 p,float level){return textureLod(albedo,p,level).rgb;}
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
uniform bool extract, bloomOn, portrait;
uniform vec2 stepUV;
out vec4 frag;
vec4 sceneSample(vec2 p){return textureLod(sceneMap,p,0.0);}
vec3 sceneColor(vec2 p){return texture(sceneMap,p).rgb;}
vec3 halo(vec2 p){return texture(glowMap,p).rgb;}
vec4 highpass(){`+bright+`}
vec4 composite(){`+finish+`}
void main(){frag=extract ? highpass() : composite();}`
};

function wg(body) {
  return body.replace('atan(d.y,d.x)','atan2(d.y,d.x)').replaceAll('dFdx(', 'dpdx(').replaceAll('dFdy(', 'dpdy(').replace(/\b(vec[234]|mat4|float|int) (\w+)\s*=/g,'var $2: $1 =')
    .replace(/\bvec([234])\b/g,'vec$1f').replace(/\bmat4\b/g,'mat4x4f')
    .replace(/\bfloat\b/g,'f32').replace(/\bint\b/g,'i32')
    .replace('i>>1','i>>1u');
}

export const gpuScene = `
struct Camera { vp:mat4x4f, light:mat4x4f, eye:vec4f, right:vec4f, up:vec4f, arena:vec4f, athletes:array<vec4f,4> }
struct Item { model:mat4x4f, inverseT:mat4x4f, color:vec4f, glow:vec4f, uv:vec4f, flags:vec4f, surface:vec4f, opts:vec4f, cloth:vec4f, hair:vec4f }
struct Rig { pose:array<mat4x4f,${BONES}> }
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
@group(0) @binding(6) var indirect:texture_2d<f32>;
@group(0) @binding(7) var complexions:texture_2d<f32>;
fn eyelid(st:vec2f)->vec3f{return textureSampleLevel(complexions,texSampler,st,2.1).rgb;}
fn complexionMap(st:vec2f)->vec3f{return textureSample(complexions,texSampler,st).rgb;}
fn probe(st:vec2f)->vec3f{return textureSampleLevel(indirect,grassSampler,st,0.0).rgb;}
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
fn swatch(p:vec2f,level:f32)->vec3f{return textureSampleLevel(albedo,texSampler,p,level).rgb;}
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
fn sceneSample(p:vec2f)->vec4f{return textureSampleLevel(image,linearSampler,p,0.0);}
fn sceneColor(p:vec2f)->vec3f{return textureSampleLevel(image,linearSampler,p,0.0).rgb;}
fn halo(p:vec2f)->vec3f{return textureSampleLevel(bloom,linearSampler,p,0.0).rgb;}
@fragment fn downsample(v:Quad)->@location(0) vec4f { return textureSampleLevel(image,linearSampler,v.uv,0.0); }
@fragment fn extract(v:Quad)->@location(0) vec4f {
  let uv=v.uv; let stepUV=vec2f(1.0)/vec2f(textureDimensions(image));
`+wg(bright)+`}
@fragment fn composite(v:Quad)->@location(0) vec4f {return lens(v.uv,false);}
@fragment fn portraitView(v:Quad)->@location(0) vec4f {return lens(v.uv,true);}
fn lens(uv:vec2f,portrait:bool)->vec4f {
  let stepUV=vec2f(1.0)/vec2f(textureDimensions(image));
  let bloomOn=textureDimensions(bloom).x>1u;
`+wg(finish)+`}`;
