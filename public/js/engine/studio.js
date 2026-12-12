// The menu reuses the active renderer, court, skeletons and material cache.
export function createStudio({scene,city,heroes,rackets,prog,store,refresh}) {
  const el=id=>document.getElementById(id);
  const views=Array.from(document.querySelectorAll('[data-look]'));
  let mode=0,model=null,time=0,venue=-1,lag=0;
  function close(){
    if(model)scene.removePlayer(model);
    model=null;mode=0;
    scene.debugCam(null);
    el('menu').classList.remove('live');
    el('catalog').hidden=true;
    for(const b of views)b.setAttribute('aria-pressed',String(+b.dataset.look===0));
  }
  function open(v){
    close();
    if(!v)return;
    mode=v;time=0;venue=city();scene.setVenue(venue);scene.setView(0);
    scene.setBall([0,0,0],false);
    model=scene.makePlayer(1,'',false,prog.hero,prog.cap);
    if(model.label)model.label.visible=false;
    if(v===1 && model.stance){
      scene.enhancePortrait(model,prog.hero);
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
    el('menu').classList.add('live');
    el('modelName').textContent=v===1?heroes[prog.hero].n:r.name;
    el('catalog').hidden=false;
    for(const b of views)b.setAttribute('aria-pressed',String(+b.dataset.look===v));
  }
  function change(d){
    if(mode===1){
      prog.hero=(prog.hero+d+heroes.length)%heroes.length;
      store.set('hero',prog.hero);
    }else{
      const list=rackets(),i=list.findIndex(r=>r.id===prog.racket);
      prog.racket=list[(i+d+list.length)%list.length].id;
      store.set('racket',prog.racket);
    }
    refresh();open(mode);
  }
  views.forEach(b=>b.onclick=()=>open(Number(b.dataset.look)));
  el('nextModel').onclick=()=>change(1);
  el('prevModel').onclick=()=>change(-1);
  return {close,get active(){return !!model},
    update(dt){
      lag+=dt;
      if(lag<1/45)return;
      dt=Math.min(0.06,lag);lag=0;time+=dt;
      if(city()!==venue){venue=city();scene.setVenue(venue)}
      const hero=mode===1,cam=scene.camera,narrow=cam.aspect<=1;
      const lens=Math.tan(cam.fov*Math.PI/360);
      const distance=(hero?1.31:0.43)/lens*(narrow?1.18:1);
      const x=narrow?0:-distance*lens*Math.min(0.85,cam.aspect*0.21);
      const y=hero?0.86:1.10;
      scene.debugCam([x,y,4+distance],[x,y,4]);
      if(hero)scene.posePlayer(model,{x:0,z:4,preview:true,previewTime:time,yaw:-0.12,speed:0,mvx:0,mvz:0,split:2,mood:0,ball:[0,1.3,9]},dt);
      else model.paddle.rotation.set(0.08,time*0.82,-0.27,'ZXY');
      return dt;
    }};
}
