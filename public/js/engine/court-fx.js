import * as F from './core/index.js';
import {canvasTex,seededRandom} from './textures.js';

// Keep surface identity independent of the selected city and its sky.
export const SURFACE_IDS={club:0,neon:1,beach:2,roof:3,forest:4};
const WRAP={ice:0x5de9ff,coral:0xff613d,gold:0xffc143};

// The canopy is drawn once into a cutout atlas. Rough edges, the gaps
// between branches and individual windows cost no extra scene draws.
function skylineMap(woodland,rng){
  return canvasTex(256,512,(g,w,h)=>{
    if(woodland){
      g.fillStyle='#29352e';
      g.fillRect(w*.485,h*.11,7,h*.89);
      for(let j=0;j<175;j++){
        const side=j%2===0?-1:1;
        const z=1-j/175,y=h*.88*z+9;
        const dx=side*(4+Math.pow(z,.68)*115)*(.48+.52*rng());
        const dy=Math.abs(dx)*.45+rng()*15;
        const l=.47+.35*rng()+.18*(1-z);
        const tint=side<0?'#284d46':'#456455';
        g.strokeStyle=tint;g.globalAlpha=l;
        g.lineWidth=5;g.beginPath();g.moveTo(128,y);g.lineTo(128+dx,y+dy);g.stroke();
        g.beginPath();
        for(let i=0;i<36;i++){
          const t=rng(),x=128+dx*t,v=y+dy*t;
          g.moveTo(x,v);g.lineTo(x+side*(4+rng()*9),v+rng()*23-13);
        }
        g.lineWidth=2+rng()*3;g.stroke();
      }
      g.globalAlpha=1;
    }else{
      // The short side is lit by sunset, the long side reflects the sky.
      g.fillStyle='#15182d';g.fillRect(14,32,220,h);
      g.fillStyle='#45354a';g.fillRect(14,32,53,h);
      g.fillStyle='#182038';g.fillRect(83,19,96,13);
      g.fillRect(93,1,3,21);g.fillRect(163,9,3,10);
      g.fillStyle='#ff8261';g.fillRect(93,1,3,4);
      g.fillStyle='#81ebff';g.fillRect(14,34,220,4);
      const windows=['#ffc178','#ffa084','#5698be','#94daff','#35759c'];
      for(let j=0;j<33;j++)for(let i=0;i<13;i++){
        const x=17+i*17,y=44+j*14;
        g.fillStyle=rng()>.28?(i<3?'#765065':'#303953'):windows[Math.floor(rng()*5)];
        g.fillRect(x,y,11,8);
      }
    }
  });
}

// One instanced silhouette layer beyond the existing stands.
// The open centre remains clear of objects in the player's sight line.
function perimeter(scene,woodland){
  const rng=seededRandom(2821),tmp=new F.Object3D(),col=new F.Color();
  const count=woodland?28:12;
  const mat=new F.MeshBasicMaterial({map:skylineMap(woodland,rng),alphaTest:.32,side:F.DoubleSide});
  const mesh=new F.InstancedMesh(new F.PlaneGeometry(1,1),mat,count*4);
  let k=0;
  for(const end of [-1,1])for(const side of [-1,1])for(let i=0;i<count;i++){
    const x=side*(3.3+i*21/count+rng()),z=end*(18.4+rng()*5);
    const h=3.7+Math.min(Math.abs(x)*.28,1.85)+rng()*3.5;
    const width=woodland?h*(.36+.2*rng()):1.6+rng()*1.5;
    tmp.position.set(x,h*.5,z);tmp.scale.set(width,h,1);tmp.updateMatrix();
    mesh.setMatrixAt(k,tmp.matrix);mesh.setColorAt(k++,col.setScalar(.54+.58*rng()));
  }
  mesh.name=woodland?'Forest perimeter':'Roof skyline';
  scene.add(mesh);return mesh;
}

export function courtFx(scene){
  let trees,skyline,wrapGeometry,wrapMap;
  const wraps=new Map();
  function surface(id,city){
    const open=city!==3;
    if(open && id===4)trees??=perimeter(scene,true);
    if(open && id===3)skyline??=perimeter(scene,false);
    if(trees)trees.visible=open && id===4;
    if(skyline)skyline.visible=open && id===3;
  }
  function setWrap(pm,id){
    if(!pm?.paddle)return;
    if(!Object.hasOwn(WRAP,id)){
      if(pm.overgrip)pm.overgrip.visible=false;
      return;
    }
    if(!wrapGeometry){
      wrapGeometry=new F.CylinderGeometry(.0164,.0175,.144,16,1,true);
      wrapMap=canvasTex(128,256,(g,w,h)=>{
        g.fillStyle='#eee';g.fillRect(0,0,w,h);
        for(let i=0;i<=8;i++){
          g.fillStyle='#fff';g.fillRect(0,i*32,128,1);
          g.beginPath();g.moveTo(0,i*32);g.lineTo(w,(i-1)*32);
          g.lineWidth=2;g.strokeStyle='#888';g.stroke();
        }
        g.fillStyle='#1f2130';g.fillRect(0,0,w,9);g.fillRect(0,h-8,w,8);
      });
    }
    if(!wraps.has(id))wraps.set(id,new F.MeshStandardMaterial({map:wrapMap,color:WRAP[id],
      roughness:.74,emissive:WRAP[id],emissiveIntensity:.21}));
    if(!pm.overgrip){
      pm.overgrip=new F.Mesh(wrapGeometry,wraps.get(id));
      pm.overgrip.position.y=pm.real ? .054 : .045;
      if(!pm.real)pm.overgrip.scale.set(1.52,1,1.52);
      pm.paddle.add(pm.overgrip);
    }
    pm.overgrip.visible=true;
    pm.overgrip.material=wraps.get(id);
  }

  // Keep the team ring visible. The thin outer ring tracks endurance,
  // a short heavier arc facing the camera appears during a gesture.
  const segments=48;
  const marker=(inner,outer,color)=>{
    const m=new F.Mesh(new F.RingGeometry(inner,outer,segments),new F.MeshBasicMaterial({
      color,transparent:true,opacity:.93,depthWrite:false,side:F.DoubleSide,fog:false}));
    m.visible=false;m.renderOrder=5;scene.add(m);return m;
  };
  function gauge(name,inner,outer,arc=false){
    const mesh=marker(inner,outer,0xffffff);
    mesh.name=name;mesh.rotation.x=-Math.PI*.5;mesh.frustumCulled=false;
    const pos=mesh.geometry.attributes.position;
    if(arc)for(let row=0;row<2;row++)for(let i=0;i<=segments;i++){
      const theta=-Math.PI*.5+(i/segments-.5)*1.76;
      const r=row?inner:outer;
      pos.setXYZ(row*(segments+1)+i,r*Math.cos(theta),r*Math.sin(theta),0);
    }
    return {mesh,pos,vertices:pos.array.slice(),shown:-1};
  }
  function setGauge(g,value,color){
    const {mesh,pos,vertices}=g;
    mesh.material.color.setHex(color);
    const fill=Math.max(1,Math.ceil(Math.min(1,value)*segments));
    if(fill===g.shown)return;
    g.shown=fill;
    // Both GPU drivers upload dynamic vertices only on a version change.
    for(let row=0;row<2;row++)for(let i=0;i<=segments;i++){
      const base=row*(segments+1);
      const k=3*(base+Math.min(i,fill));
      pos.setXYZ(base+i,vertices[k],vertices[k+1],0);
    }
    pos.needsUpdate=true;
  }
  const stamina=gauge('Stamina',.564,.616);
  const power=gauge('Shot power',.66,.745,true);
  const track=gauge('Power track',.64,.765,true).mesh;
  power.mesh.renderOrder=6;
  track.material.color.setHex(0x071429);
  function setStamina(p,value){
    stamina.mesh.visible=!!p && Number.isFinite(value) && value>0;
    if(!stamina.mesh.visible)return;
    stamina.mesh.position.set(p.x,.032,p.z);
    setGauge(stamina,value,value<.22?0xff5132:value<.45?0xffc83d:0x65efde);
  }
  function setPower(p,value,team){
    track.visible=power.mesh.visible=!!p && Number.isFinite(value);
    if(!track.visible)return;
    power.mesh.position.set(p.x,.039,p.z);track.position.set(p.x,.036,p.z);
    track.rotation.z=power.mesh.rotation.z=team===1?Math.PI:0;
    setGauge(power,value,value>.85?0xff5322:value>.55?0xffb427:0x75fff1);
  }
  const hint=marker(.138,.187,0x9bfeff);
  hint.name='Wall intercept';
  const guide=new F.Mesh(new F.BoxGeometry(.016,1,.016),
    new F.MeshBasicMaterial({color:0x7be6fc,transparent:true,opacity:.53,depthWrite:false}));
  guide.visible=false;guide.renderOrder=4;scene.add(guide);
  const triangle=marker(.115,.21,0xffbc53);
  triangle.geometry.dispose();
  triangle.geometry=new F.RingGeometry(.117,.228,3);
  triangle.rotation.z=Math.PI/2;
  triangle.name='Fence intercept';
  function setWallHint(e,sharp=false,seconds=1){
    const p=e?.p,n=e?.n;
    const fence=e?.type==='post'||e?.type==='mesh';
    const shown=!!p && !!n && p[1]>=0 && p[1]<=(fence?4.05:3.05);
    hint.visible=shown && !fence;triangle.visible=shown && fence;
    guide.visible=shown && p[1]>.22;
    if(!shown)return;
    const x=p[0]+.061*n[0],z=p[2]+.061*n[2];
    const ring=fence?triangle:hint;
    ring.position.set(x,p[1],z);
    ring.rotation.y=Math.atan2(n[0],n[2]);
    ring.scale.setScalar((sharp?1.34:1)*(1+Math.max(0,.35-seconds)*.65));
    ring.material.color.setHex(fence?0xffbe38:sharp?0xffffff:0x9bfeff);
    guide.material.color.copy(ring.material.color);
    const h=Math.max(.02,p[1]-.19);
    guide.position.set(x,.5*h,z);guide.scale.y=h;
  }
  function dispose(){
    wrapGeometry?.dispose();wrapMap?.dispose();
    for(const m of wraps.values())m.dispose();
  }
  return {surface,setWrap,setStamina,setPower,setWallHint,dispose};
}
