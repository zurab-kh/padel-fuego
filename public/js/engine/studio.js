// The menu reuses the active renderer, court, skeletons and material cache.
export function createStudio({scene,city,heroes,rackets,prog,store,refresh}) {
  const el=id=>document.getElementById(id);
  const views=Array.from(document.querySelectorAll('[data-look]'));
  let mode=0,model=null,time=0,venue=-1,lag=0;
  const quiet=matchMedia('(prefers-reduced-motion: reduce)');
  let art=false;
  const cover=views.find(b=>b.dataset.look==='0');
  function home(){
    if(!art && !quiet.matches && scene.quality()!=='low' && !model)open(3);
  }
  function close(){
    if(model)scene.removePlayer(model);
    model=null;mode=0;
    cover.textContent=art?'Эфир':'Арт';
    scene.debugCam(null);
    el('menu').classList.remove('live','cinema');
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
    if(v!==2 && model.stance){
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
    if(v===3){
      cover.setAttribute('aria-pressed','false');
      el('menu').classList.add('cinema');
      return;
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
  views.forEach(b=>b.onclick=()=>{
    const v=Number(b.dataset.look);
    if(!v && mode===3){art=true;close();return;}
    art=false;
    if(v)open(v);else {close();home();}
  });
  el('nextModel').onclick=()=>change(1);
  el('prevModel').onclick=()=>change(-1);
  return {close,home,get cinema(){return mode===3},get active(){return !!model},
    update(dt){
      lag+=dt;
      if(lag<(mode===3?1/30:1/45)-0.0005)return;
      dt=Math.min(0.06,lag);lag=0;time+=dt;
      if(city()!==venue){venue=city();scene.setVenue(venue)}
      const hero=mode!==2,cam=scene.camera,narrow=cam.aspect<=1;
      const lens=Math.tan(cam.fov*Math.PI/360);
      if(mode===3){
        const orbit=0.16*Math.sin(time*0.32);
        const span=(narrow?0.98:1.04)+0.04*Math.cos(time*0.37);
        const offset=span*cam.aspect*(narrow?0.46:cam.aspect>1.8?0.20:0.29);
        const center=narrow?1.19:0.92;
        const radius=span/lens;
        const cx=-offset+radius*Math.sin(orbit);
        scene.debugCam([cx,center+0.07,4+radius*Math.cos(orbit)],[-offset,center,4]);
        scene.posePlayer(model,{x:0,z:4,preview:true,previewTime:time,yaw:-0.31+orbit,
          speed:0,mvx:0,mvz:0,split:2,mood:0,ball:[cx+0.35*Math.sin(time*0.67),1.5,6.6]},dt);
        return dt;
      }
      const distance=(hero?1.31:0.43)/lens*(narrow?1.18:1);
      const x=narrow?0:-distance*lens*Math.min(0.85,cam.aspect*0.21);
      const y=hero?0.86:1.10;
      scene.debugCam([x,y,4+distance],[x,y,4]);
      if(hero)scene.posePlayer(model,{x:0,z:4,preview:true,previewTime:time,yaw:-0.12,speed:0,mvx:0,mvz:0,split:2,mood:0,ball:[0,1.3,9]},dt);
      else model.paddle.rotation.set(0.08,time*0.82,-0.27,'ZXY');
      return dt;
    }};
}
