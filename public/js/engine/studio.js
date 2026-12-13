import {C,makeShot} from '../physics.js';
import {collideBlade} from './blade.js';

// The locker reuses the active renderer, court, skeletons and material cache.
export function createStudio({scene,city,heroes,rackets,prog,store,refresh}) {
  const el=id=>document.getElementById(id);
  const views=Array.from(document.querySelectorAll('[data-look]'));
  let mode=0,model=null,time=0,venue=-1,lag=0,index=0,frozen=false;
  const freeze=el('freezeStroke'),portrait=el('portraitView');
  const angle=el('strokeAngle');
  const angles=[-.34,1.22,Math.PI+.24];
  const nextView=['Сбоку','Со спины','Спереди'];
  let closeUp=false,view=0,orbit=angles[0];
  angle.onclick=()=>{
    view=(view+1)%angles.length;
    angle.textContent=nextView[view];
  };
  const target=scene.camera.position.clone();
  function frameHead(on){
    closeUp=on;
    portrait.textContent=on?'Во весь рост':'Крупный план';
    portrait.setAttribute('aria-pressed',String(on));
    scene.setPortrait(on?25:0);
  }
  portrait.onclick=()=>frameHead(!closeUp);
  const shots=[
    ['Форхенд','drive',1,1],['Бэкхенд','drive',1,-1,false],['Подача','serve',.85,1],
    ['Смэш','smash',2.12,1],['Резаный','slice',.78,-1],['С лёта','volley',1.25,1],
    ['Свеча','lob',.84,1],['Укороченный','drop',1,-1],['Бандеха','bandeja',1.96,1],
    ['Вибора','vibora',1.98,1],['Чикита','chiquita',.78,1],['Бахада','bajada',1.45,1],
    ['Por 3','por3',2.12,1],['Низкая защита','slice',.65,1,false,.81,14],
    ['Перехват','volley',1.18,-1,false,.70,22],['Двуручный бэкхенд','drive',1,-1,true]
  ].map(([label,kind,h,side,twoHanded,width,pace=12])=>{
    const over=h>1.75;
    const reach=width?[-side*(width-.45),0]:null;
    const cp=[-side*(width??(over?.2:kind==='serve'?C.SERVE_X:side<0?.58:.69)),h,4.35];
    const incoming=kind==='serve'?[0,.7,0]:[0,over?-3:-.2,-pace];
    const impact=collideBlade({player:{x:0,z:4},team:1,kind,aim:0,power:.6,
      from:cp.map((x,i)=>x-incoming[i]*C.DT),to:cp,predicted:cp,dt:C.DT,radius:C.RS});
    const result=makeShot({team:1,kind,p:cp,impact,aim:0,power:.6,rnd:()=>.5});
    return {label,kind,h,side,twoHanded,reach,pace,over,cp:result.p,incoming,contact:result.contact,velocity:result.v,top:result.tp};
  });
  const ball=[0,0,0];
  function sample(t,dt,renderBall=true){
    const shot=shots[index];
    if(renderBall){
      const v=t<0?shot.incoming:shot.velocity;
      for(let i=0;i<3;i++)ball[i]=shot.cp[i]+t*v[i];
      ball[1]-=C.G*t*t*.5;
      scene.setBall(ball,Math.abs(t)<.28 && ball[1]>0,'studio');
    }
    scene.posePlayer(model,{x:0,z:4,yaw:0,speed:0,mvx:0,mvz:0,split:2,mood:0,ball:shot.cp,
      prep:t<0?{...shot,dt:-t,w:Math.min(1,(t+.63)/.4)}:null,
      swing:t>=0?{...shot,t,p:Math.min(1,t/(shot.over?.62:.55))}:null},dt);
  }
  function showShot(){
    time=0;
    el('modelName').textContent=shots[index].label+' · ½×';
    freeze.textContent=frozen?'Продолжить':'Стоп-кадр';
    freeze.setAttribute('aria-pressed',String(frozen));
    // Scrub the actual rig from ready to impact, including planted feet.
    if(frozen){
      for(let f=-36;f<=0;f++)sample(f/60,1/60,f===0);
      time=1.26;
    }
  }
  freeze.onclick=()=>{
    if(mode!==3)return;
    frozen=!frozen;
    if(frozen)showShot();
    else {freeze.textContent='Стоп-кадр';freeze.setAttribute('aria-pressed','false');}
  };
  function close(){
    if(mode===3)scene.setBall(ball,false);
    if(model)scene.removePlayer(model);
    if(closeUp)frameHead(false);
    angle.hidden=portrait.hidden=true;
    view=0;orbit=angles[0];angle.textContent=nextView[0];
    model=null;mode=0;freeze.hidden=true;frozen=false;
    scene.debugCam(null);
    el('catalog').hidden=true;
    for(const b of views)b.setAttribute('aria-pressed',String(+b.dataset.look===0));
  }
  function open(v){
    close();
    if(!v)return;
    mode=v;time=0;venue=city();scene.setVenue(venue);scene.setView(0);
    scene.setBall([0,0,0],false);
    model=scene.makePlayer(1,'',false,prog.hero,prog.cap);
    portrait.hidden=v!==1 || !model.bones?.Head;
    if(model.label)model.label.visible=false;
    if(v!==2 && model.stance){
      // A soft contact patch at each sole uses the existing shadow texture.
      model.shadow.visible=false;
      for(const leg of model.stance.legs){
        leg.patch=model.shadow.clone();
        leg.patch.visible=true;
        leg.patch.scale.set(0.33,0.65,1);
        model.g.add(leg.patch);
      }
    }
    const r=rackets().find(r=>r.id===prog.racket) || rackets()[0];
    scene.setRacket(model,r);
    if(v===2){
      scene.scene.add(model.paddle);
      model.g.visible=false;
      model.paddle.position.set(0,0.93,4);
    }
    el('modelName').textContent=v===1?heroes[prog.hero].n:r.name;
    el('catalog').hidden=false;
    if(v===3){angle.hidden=freeze.hidden=false;showShot();}
    for(const b of views)b.setAttribute('aria-pressed',String(+b.dataset.look===v));
  }
  function change(d){
    if(mode===3){index=(index+d+shots.length)%shots.length;showShot();return;}
    if(mode===1){
      prog.hero=(prog.hero+d+heroes.length)%heroes.length;
      store.set('hero',prog.hero);
    }else{
      const list=rackets(),i=list.findIndex(r=>r.id===prog.racket);
      prog.racket=list[(i+d+list.length)%list.length].id;
      store.set('racket',prog.racket);
    }
    const keepFocus=closeUp;
    refresh();open(mode);
    if(keepFocus && !portrait.hidden)frameHead(true);
  }
  views.forEach(b=>b.onclick=()=>open(Number(b.dataset.look)));
  el('nextModel').onclick=()=>change(1);
  el('prevModel').onclick=()=>change(-1);
  return {close,open,get active(){return !!model},
    update(dt){
      lag+=dt;
      if(lag<1/45-0.0005)return;
      dt=Math.min(0.06,lag);lag=0;if(!frozen)time+=dt;
      if(city()!==venue){venue=city();scene.setVenue(venue)}
      const hero=mode!==2,cam=scene.camera,narrow=cam.aspect<=1;
      const lens=Math.tan(cam.fov*Math.PI/360);
      const span=mode===3?(shots[index].over?1.51:1.32):hero?1.31:.43;
      const distance=span/lens*(narrow?1.18:1);
      const x=narrow?0:distance*lens*Math.min(0.52,cam.aspect*0.20);
      const y=mode===3?(shots[index].over?1.16:.94):hero?.86:1.10;
      if(mode===3){
        // Keep the frame still while the camera circles the player.
        const delta=angles[view]-orbit;
        orbit+=Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-dt*11));
        const sn=Math.sin(orbit),cs=Math.cos(orbit);
        // In portrait, centre the player and blade together. Otherwise a
        // wide forehand can leave the frame when seen from behind.
        const cp=shots[index].cp;
        const aim=narrow?.38*(cp[0]*cs-(cp[2]-4)*sn):x;
        const cx=aim*cs,cz=4-aim*sn;
        scene.debugCam([cx+distance*sn,y+.21,cz+distance*cs],[cx,y,cz]);
        if(!frozen)sample((time%3.38)*.5-.63,dt*.5);
        return dt;
      }
      scene.debugCam(hero?[x+.095*distance,1.32,4+.995*distance]:[x,y,4+distance],[x,y,4]);
      if(hero)scene.posePlayer(model,{x:0,z:4,preview:true,previewTime:time,yaw:-0.05,speed:0,mvx:0,mvz:0,split:2,mood:0,ball:[0,1.3,9]},dt);
      else model.paddle.rotation.set(0.08,time*0.82,-0.27,'ZXY');
      if(closeUp){
        model.bones.Head.getWorldPosition(target);
        // Long lens keeps facial proportions stable. Keep space under the
        // chin for the selector in portrait and beside it in landscape.
        const span=narrow?Math.max(.34,.176/cam.aspect):.302;
        const d=span/lens,turn=.095+.18*Math.sin(time*.49);
        const focus=target.y+(narrow?-.011:.061);
        const offset=narrow?0:span*Math.min(.52,cam.aspect*.2);
        const centre=target.x+offset;
        scene.debugCam([centre+d*Math.sin(turn),target.y+.133,target.z+d*Math.cos(turn)],[centre,focus,target.z]);
      }
      return dt;
    }};
}
