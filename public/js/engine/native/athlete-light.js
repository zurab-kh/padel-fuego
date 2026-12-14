// Shared by the GLSL and WGSL compilers. All material coordinates are
// attached to the rest mesh, including the print across the rib cage.
export const athleteSurface=`
  float faceMix=0.0;
  float skinWeight=0.0;
  float jersey=0.0;
  float shorts=0.0;
  float badge=0.0;
  if(mode==14.0){
    float number=abs(obj.flags.w);
    float height=tint.g-1.0;
    float lateral=tint.r;
    float closeRange=1.0-smoothstep(2.0,6.0,length(cam.eye.xyz-world));
    faceMix=clamp(-tint.b*1.52,0.0,1.0);
    float red=max(pigment.r,.003);
    float warm=smoothstep(.018,.09,red-pigment.b)*smoothstep(.48,.71,pigment.g/red);
    warm=warm*(1.0-smoothstep(.948,1.0,pigment.g/red));
    float chroma=max(pigment.g,pigment.b)-min(pigment.r,min(pigment.g,pigment.b));
    float dye=max(smoothstep(.15,.37,chroma),smoothstep(.35,.56,pigment.r-pigment.b));
    jersey=dye*smoothstep(.49,.59,height)*(1.0-smoothstep(.914,.961,height));
    shorts=(1.0-smoothstep(.17,.33,max(pigment.r,pigment.g)))*smoothstep(.28,.37,height)*(1.0-smoothstep(.59,.65,height));
    shorts=shorts*(1.0-smoothstep(.019,.087,pigment.r-pigment.b));
    jersey=jersey*(1.0-shorts);
    float skin=warm*(1.0-jersey)*(1.0-shorts);
    float collar=1.0-smoothstep(.0,.042,abs(height-.945));
    base=base*(1.0-.145*collar*skin);
    vec3 grade=vec3(.62,.44,.353);
    if(number==2.0){grade=vec3(.48,.34,.28);}
    if(number==3.0){grade=vec3(.69,.50,.40);}
    if(number==4.0){grade=vec3(.76,.67,.67);}
    if(number==5.0){grade=vec3(.73,.55,.44);}
    if(number==6.0){grade=vec3(1.09,.92,.89);}
    if(number==7.0){grade=vec3(.65,.48,.37);}
    if(number==8.0){grade=vec3(.77,.59,.51);}
    float throat=smoothstep(.90,.957,height);
    grade=grade*vec3(.94,.94,.96)*(1.0-.15*throat);
    base=base*mix(vec3(1.0),grade,skin);
    if(number==4.0 || number==6.0){
      float wrist=mix(.35,.68,step(5.5,number));
      float hand=smoothstep(wrist,wrist+.082,abs(lateral))*(1.0-smoothstep(.98,1.12,height));
      vec3 palm=mix(vec3(.198,.088,.055),vec3(.11,.055,.04),step(5.5,number));
      base=mix(base,palm*(.51+pigment.r*.66),hand*smoothstep(.47,.68,pigment.r)*smoothstep(.035,.13,pigment.r-pigment.b));
    }
    // Linear reflectance with a small toe lift for the eye sockets.
    vec2 faceUV=vec2(tint.r,tint.g-3.0);
    vec3 features=complexionMap(faceUV);
    // In atlas pixels the aperture tracks the two eye centres. The upper
    // lid sweeps down over the iris and the lower lid only rises slightly.
    if(obj.uv.w>.001 && faceMix>.03 && closeRange>.01){
      vec2 pos=faceUV*vec2(1683.0,935.0)-obj.uv.xy;
      float dx=abs(abs(pos.x)-.5*obj.uv.z);
      float aperture=12.4*max(0.0,1.0-dx*dx*.00108);
      float topLid=mix(-aperture-2.0,aperture*.88+.6,obj.uv.w);
      float lid=smoothstep(-aperture-4.0,-aperture,pos.y)*(1.0-smoothstep(topLid,topLid+1.6,pos.y));
      lid=lid*(1.0-smoothstep(22.0,32.0,dx))*smoothstep(.0,.21,obj.uv.w);
      vec3 fold=eyelid(vec2(faceUV.x,(obj.uv.y+25.0+pos.y*.43)/935.0));
      fold=fold*(.73+.22*smoothstep(-aperture,1.0,pos.y)-.56*smoothstep(topLid-2.7,topLid,pos.y));
      features=mix(features,fold,lid);
    }
    vec3 diffuse=pow(features,vec3(1.98))*.73;
    base=mix(base,diffuse,faceMix);
    skinWeight=mix(skin,1.0,faceMix);
    // Match jerseys: tailored side panels, slant-placket piping and a
    // three-stroke Fuego mark on the left chest. Preserve the kit colours.
    float side=abs(lateral);
    float cut=side+.045*sin((height-.5)*8.0)-.177;
    float sidePanel=smoothstep(-.008,.003,cut)*(1.0-smoothstep(.197,.244,side));
    float stripe=1.0-smoothstep(.0012,.0038,abs(cut+.006));
    float yoke=height-.779-.23*lateral;
    float band=smoothstep(.0,.004,yoke)*(1.0-smoothstep(.010,.014,yoke));
    float shadowBand=smoothstep(.0,.012,yoke)*(1.0-smoothstep(.044,.048,yoke));
    vec3 panel=mix(base,vec3(.009,.021,.042),sidePanel*.73);
    panel=panel*(.52+.36*smoothstep(.54,.91,height))*(1.0-.17*shadowBand);
    panel=panel+(.14*stripe+.033*band)*closeRange;
    if(obj.surface.z < -.5){
      // Ice and coral leave the original team colour on the shoulders,
      // sleeves and lower back. The two cuts follow the bind-pose torso.
      vec3 ink=mix(vec3(.048,.83,1.0),vec3(1.0,.078,.041),step(1.5,-obj.surface.z));
      float chest=1.0-smoothstep(.175,.205,side);
      float v=abs(height-.709-.36*side);
      float slash=1.0-smoothstep(.028,.033,v);
      float keyline=1.0-smoothstep(.044,.051,v);
      float ribPanel=sidePanel*smoothstep(.58,.65,height)*(1.0-smoothstep(.79,.86,height));
      float pattern=max(chest*slash,ribPanel);
      float textile=.66+.32*max(pigment.r,max(pigment.g,pigment.b));
      panel=mix(panel,vec3(.008,.015,.037),keyline*chest*.89);
      panel=mix(panel,ink*textile,pattern*.95);
      panel=panel+vec3(.31)*chest*(1.0-smoothstep(.001,.004,abs(v-.022)));
    }
    float markY=(height-.871)*1.48;
    float markX=lateral-.089-markY*.32;
    float dash=min(abs(markX),min(abs(markX-.011),abs(markX+.011)));
    badge=(1.0-smoothstep(.0025,.0048,dash))*(1.0-smoothstep(.009,.012,abs(markY)))*jersey;
    base=mix(base,panel,jersey);
    // Neck opening in the same rig space as the garment. Leave the two
    // woven polo collars intact. The knit edge shades the fabric below it.
    if(number!=3.0 && number!=7.0){
      float opening=.957;
      float curve=3.0;
      if(number==2.0){opening=.930;curve=6.6;}
      if(number==4.0){opening=.953;}
      if(number==5.0){opening=.959;curve=4.3;}
      if(number==6.0){opening=.966;}
      if(number==8.0){opening=.892;curve=5.1;}
      float edge=opening+curve*side*side-height;
      float neckEdge=(1.0-smoothstep(.058,.083,side))*smoothstep(-.003,.0005,edge);
      float rib=neckEdge*(1.0-smoothstep(.007,.010,edge));
      float stitch=neckEdge*(1.0-smoothstep(.00045,.0015,abs(edge-.011)));
      float piping=closeRange*(.79+.21*sin(lateral*1440.0));
      base=base*(1.0-.36*rib-.19*stitch);
      base=base+vec3(.09,.086,.084)*stitch*piping;
    }
    base=mix(base,vec3(.91,.97,1.0),badge);
    vec3 navy=vec3(.009,.016,.034)+base*.41;
    float seam=1.0-smoothstep(.002,.005,abs(side-.177));
    navy=navy*(.8+.31*smoothstep(.155,.197,side));
    base=mix(base,navy+vec3(.052,.073,.098)*seam*closeRange,shorts);
  }
`;

export const athleteLight=`
    if(mode==14.0){
      float nearPlayer=1.0-smoothstep(2.5,6.8,length(world-cam.eye.xyz));
      float nightGame=1.0-step(.5,abs(cam.arena.x-1.0));
      vec3 keyDir=normalize(vec3(-.69,.75,.53)+eye*.66);
      vec3 backDir=normalize(vec3(.71,.34,-.88));
      float cosine=dot(n,keyDir);
      vec3 broad=clamp((vec3(cosine)+vec3(.42,.31,.26))/vec3(1.42,1.31,1.26),vec3(.0),vec3(1.0));
      vec3 bounce=vec3(.205,.242,.295)+vec3(.144,.165,.225)*(.5+.5*n.y);
      vec3 lamp=mix(vec3(1.13,1.01,.92),vec3(.92,1.01,1.12),nightGame);
      vec3 ambience=clamp(radiance,vec3(.16),vec3(1.72));
      vec3 light=mix(bounce+lamp*broad,ambience,.12+.17*(1.0-nearPlayer));
      float cloth=max(jersey,shorts);
      float rim=pow(1.0-nv,2.7)*max(0.0,dot(n,backDir));
      float glossDot=clamp(dot(n,normalize(eye+keyDir)),0.0,1.0);
      float fibre=0.0;
      if(q>0.0 && nearPlayer>.01){
        float tension=dot(obj.cloth.xyz,n)*78.0+obj.hair.w*46.0;
        float pleat=uv.y*86.0+sin(uv.x*33.0)*2.1+tension;
        float thread=sin((uv.x+uv.y)*710.0)*sin((uv.y-uv.x)*780.0);
        float weave=sin(tint.r*1085.0+sin(tint.g*763.0))*cos(tint.g*1151.0);
        fibre=nearPlayer*(thread*.032+.068*sin(pleat)+.042*sin(pleat*1.92)+weave*.066*jersey);
      }
      float nd=clamp(dot(n,sun),0.0,1.0);
      float pores=skinWeight*(.017*pow(glossDot,22.0)+.022*pow(glossDot,88.0));
      float specular=pores+.012*pow(glossDot,12.0)*cloth;
      vec3 edge=mix(vec3(1.0,.62,.34),vec3(.35,.68,1.0),smoothstep(-.56,.56,n.x));
      vec3 wrapLight=vec3(.095,.023,.012)*skinWeight*(1.0-nv)*nd;
      float cavity=mix(1.0,.74+.26*smoothstep(-.87,.08,n.y),skinWeight);
      lit=base*light*(1.0+cloth*fibre)*cavity+wrapLight;
      lit=lit+edge*rim*(.12+.09*cloth)+vec3(.98,.94,.87)*specular;
      lit=lit+base*nd*.085+cloth*vec3(.018,.026,.046)*fres;
      // Preserve silhouettes at the broadcast camera distance.
      lit=lit+(1.0-nearPlayer)*(base*.12+vec3(.075,.102,.136)*fres);
      if(q>0.0 && nearPlayer>.01){
        float hair=(1.0-faceMix)*(1.0-smoothstep(.011,.068,dot(base,vec3(.22,.7,.08))))*smoothstep(1.93,2.025,tint.g);
        float nap=sin(uv.x*1283.0+sin(uv.y*63.0)*4.0+sin(uv.y*117.0)+sin(uv.x*416.0));
        float scatter=.006+.015*pow(glossDot,10.0)+.023*pow(1.0-nv,1.7);
        lit=lit+nearPlayer*hair*scatter*(1.0+.27*nap)*vec3(.75,.83,.97);
      }
    }
`;
