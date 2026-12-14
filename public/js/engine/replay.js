// A time-bounded recording of final, post-IK transforms. No new simulation,
// audio or scoring while watching. Playback uses a different broadcast camera.
const N=256, STEP=1/30;
export class Replay {
  constructor(){this.frames=[];this.spare=[];this.reset();}
  reset(){
    this.playing=false;this.selected=false;this.bestInfo=null;
    this.tracks=[];this.models=[];this.layout=null;
    this.startRally(-1);
  }
  startRally(rid){
    this.count=0;this.next=0;this.last=-Infinity;this.rid=rid;
    this.hits=0;this.highlights=0;this.lastShot=-Infinity;this.started=null;
  }
  bind(players){
    let unchanged=players.length===this.models.length;
    for(let i=0;unchanged && i<players.length;i++){
      const m=players[i].mesh,old=this.models[i];
      unchanged=m?.g===old.g && m?.body===old.body && m?.model===old.model;
    }
    if(unchanged)return this.tracks.length>0;
    // rebuildKeep may replace the whole squad after a reconnect. Rebind
    // equivalent rigs, but never apply one hero's bone order to another.
    const models=[],tracks=[],layout=[];
    for(const p of players){
      const m=p.mesh;
      if(!m?.g || !m.body){this.reset();return false;}
      models.push({g:m.g,body:m.body,model:m.model});
      tracks.push(m.g,m.body);
      const names=[];
      m.model?.traverse(o=>{if(o.isBone){tracks.push(o);names.push(o.name);}});
      layout.push([m.hero??p.choice,names]);
    }
    const key=JSON.stringify(layout);
    if(key!==this.layout)this.reset();
    this.models=models;this.tracks=tracks;this.layout=key;
    this.width=tracks.length*7+3;
    return tracks.length>0;
  }
  saveCandidate(){
    if(this.count<3)return;
    const duration=this.last-this.started;
    const old=this.bestInfo;
    if(old && (this.hits<old.hits || (this.hits===old.hits &&
       (this.highlights<old.highlights || (this.highlights===old.highlights && duration<=old.duration)))))return;
    this.bestInfo={rid:this.rid,hits:this.hits,highlights:this.highlights,duration,
      seconds:this.last-this.at(0).t,count:this.count,next:this.next,last:this.last};
    // Exchange ownership of two fixed rings only when a rally wins.
    // The following rally can overwrite the former best without a copy.
    const tmp=this.spare;this.spare=this.frames;this.frames=tmp;
  }
  selectBest(players){
    if(players && !this.bind(players))return false;
    if(this.selected)return true;
    this.saveCandidate();
    if(!this.bestInfo)return false;
    const tmp=this.spare;this.spare=this.frames;this.frames=tmp;
    const {rid,count,next,last}=this.bestInfo;
    this.rid=rid;this.count=count;this.next=next;this.last=last;
    this.selected=true;
    return true;
  }
  at(i){return this.frames[(this.next-this.count+i+N)%N];}
  capture(t,rid,players,ball,shot){
    if(this.selected)this.reset();
    if(!this.bind(players))return;
    if(this.rid!==rid){this.saveCandidate();this.startRally(rid);}
    // The predicted shot and its authoritative echo share the sequence.
    // Count before sampling so render rate cannot change the score.
    const seq=shot.s??shot.t0??0;
    if(seq>this.lastShot){
      this.lastShot=seq;this.hits++;
      if(shot.fx || shot.kind==='por3')this.highlights+=3;
      else if(shot.kind==='smash' || shot.kind==='bajada')this.highlights+=2;
      else if(shot.kind==='volley')this.highlights++;
    }
    if(t-this.last<STEP-0.001)return;
    if(this.started===null)this.started=t;
    const f=this.frames[this.next]??(this.frames[this.next]={});
    if(f.data?.length!==this.width)f.data=new Float32Array(this.width);
    f.data.set(ball,0);f.t=t;f.contact=Number.isFinite(shot.t0) && Math.abs(t-shot.t0)<0.14;f.kind=shot.kind;f.fx=shot.fx;f.tp=shot.tp;
    let offset=3;
    for(const o of this.tracks){
      o.position.toArray(f.data,offset);o.quaternion.toArray(f.data,offset+3);offset+=7;
    }
    this.last=t;this.next=(this.next+1)%N;this.count=Math.min(this.count+1,N);
  }
  cycle(){
    this.angle=(this.angle+1)%4;
    return ['Авто','За линией','Сбоку','Сверху'][this.angle];
  }
  begin(scene){
    if(this.count<3)return false;
    this.q=this.tracks[0].quaternion.clone();this.playing=true;this.angle=0;
    this.ball=[0,0,0];this.cursor=0;this.time=this.at(0).t;
    scene.setTiming(null);scene.setPower(null);scene.setAim(null);scene.setLanding(null);scene.setServeBox(null);scene.setBall(this.ball,false);
    scene.setStamina?.(null);scene.setWallHint?.(null);
    return true;
  }
  advance(dt,scene,team){
    if(!this.playing)return false;
    this.time+=Math.min(dt,0.06)*(this.at(this.cursor).contact?0.33:0.68);
    while(this.cursor+1<this.count-1 && this.at(this.cursor+1).t<this.time)this.cursor++;
    const a=this.at(this.cursor),b=this.at(this.cursor+1);
    const f=Math.min(1,Math.max(0,(this.time-a.t)/Math.max(0.001,b.t-a.t)));
    const mix=i=>a.data[i]+(b.data[i]-a.data[i])*f;
    let i=3;
    for(const o of this.tracks){
      o.position.set(mix(i),mix(i+1),mix(i+2));
      o.quaternion.fromArray(a.data,i+3).slerp(this.q.fromArray(b.data,i+3),f);
      i+=7;
    }
    for(i=0;i<3;i++)this.ball[i]=mix(i);
    scene.setBall(this.ball,true,a.fx,null,a.kind,a.tp);
    const sign=team?-1:1;
    const k=(this.time-this.at(0).t)/Math.max(0.01,this.last-this.at(0).t);
    const x=mix(0),y=mix(1),z=mix(2);
    const angle=this.angle || (this.last-this.at(0).t<2.2?1:k<0.39?1:k<0.74?2:3);
    const pad=scene.camera?.aspect<1?1.32:1;
    if(angle===1)scene.debugCam([sign*(4.4-7*k),4.8+2.4*k,sign*15.4*pad],[x*0.52,0.82+y*0.21,z*0.48]);
    if(angle===2)scene.debugCam([sign*10.4*pad,5.6,z*0.55],[x*0.62,0.6+y*0.45,z*0.83]);
    if(angle===3)scene.debugCam([x*0.4,15.2*pad,sign*5.7+z*0.42],[x*0.53,0,z*0.64]);
    return this.time<this.last+0.25;
  }
  stop(scene){this.playing=false;scene.debugCam(null);scene.setBall([0,0,0],false);}
}
