import * as F from './core/index.js';

// Read actual collision events only. A second pane of glass is handled in
// order, and a wall that ends the rally never promises a playable rebound.
export function readCourt(out,tr,elapsed,sign){
  out.floor=out.wall=null;
  if(!tr)return out;
  for(const e of tr.events){
    if(e.t<elapsed)continue;
    if(e.t>=tr.outcome.t-1e-6)break;
    if(e.p[2]*sign<=0)continue;
    if(!out.floor && e.type==='floor')out.floor=e;
    if(!out.wall && e.t<=elapsed+1 && (e.type==='glass'||e.type==='mesh'||e.type==='post'))out.wall=e;
    if(out.floor && (out.wall||e.t>elapsed+1))break;
  }
  return out;
}

// Fit the width of the action to the short axis on tall phones. This is
// independent of zoom effects and never changes the service camera.
export function frameWidth(me,partner,ball,sign,aspect){
  const px=partner?.x??me;
  const near=ball && ball.z*sign>-.5;
  const edge=near?ball.x:me;
  const min=Math.min(me,px,edge),max=Math.max(me,px,edge);
  const split=Math.abs(px-me);
  // Opposite doors need a wider view even when the ball is off screen.
  const width=max-min, spill=Math.max(Math.abs(min),Math.abs(max))-4.6;
  const factor=Math.max(0,Math.min(1,(.96-aspect)*1.95));
  return Math.min(7.5,Math.max(0,width-4.3)*factor*.76+Math.max(0,spill)*.6+
    Math.max(0,split-9.5)*.24);
}

// The flags are one shared, double-sided ribbon mesh. Two anchor points,
// eight segments per ribbon. They stream only in the crosswind preset.
export function windRibbons(scene){
  const vertices=new Float32Array(2*18*3),indices=[];
  for(let n=0;n<2;n++)for(let j=0;j<8;j++){
    const i=n*18+2*j;
    indices.push(i,i+1,i+2,i+1,i+3,i+2);
  }
  const pos=new F.BufferAttribute(vertices,3);
  const geo=new F.BufferGeometry().setAttribute('position',pos).setIndex(indices);
  const mesh=new F.Mesh(geo,new F.MeshBasicMaterial({color:0xff9b32,side:F.DoubleSide,fog:false}));
  mesh.frustumCulled=mesh.visible=false;
  mesh.name='Crosswind';scene.add(mesh);
  let frame=-1;
  return (wind,time,reduced,sign)=>{
    mesh.scale.z=sign;
    mesh.visible=!!wind;
    const tick=reduced?0:Math.floor(time*24);
    if(!wind||tick===frame)return;
    frame=tick;
    for(let n=0;n<2;n++)for(let j=0;j<=8;j++){
      const u=j/8,phase=tick*.36-6*u+n;
      const x=(n?3:-3)+Math.sign(wind)*u*.94;
      const y=3.92-.09*u+.066*u*Math.sin(phase);
      const z=-9.94+.09*u*Math.cos(phase);
      const half=.095*(1-.82*u);
      pos.setXYZ(n*18+2*j,x,y-half,z);pos.setXYZ(n*18+2*j+1,x,y+half,z);
    }
    pos.needsUpdate=true;
  };
}

// In camera space a subject at (x,-d) fits if |x-pan| <= (d+pull)*slope.
// Compute the intersection for the near player, the ball and a forthcoming
// wall contact. Translating along local axes keeps the horizon level.
export class CourtFrame {
  constructor(){
    this.local=new F.Vector3();
    this.reset();
  }
  reset(){this.pan=this.pull=0}
  include(x,y,z,margin){
    const p=this.local.set(x,y,z).applyMatrix4(this.inverse);
    const reach=-p.z*this.slope-margin;
    this.left=Math.max(this.left,p.x-reach);
    this.right=Math.min(this.right,p.x+reach);
  }
  fit(camera,dt,playerX,playerZ,ball,wall,partner){
    camera.updateMatrixWorld();
    this.inverse=camera.matrixWorldInverse;
    const tan=1/camera.projectionMatrix.elements[5];
    this.slope=tan*camera.aspect*.89;
    this.left=-Infinity;this.right=Infinity;
    this.include(ball.x,ball.y,ball.z,.19);
    const bx=this.local.x,bd=-this.local.z;
    // Keep an incoming high lob under the top edge of the frame.
    const vertical=Math.max(0,this.local.y/(tan*.85)-bd);
    this.include(playerX,1.42,playerZ,.38);
    if(wall)this.include(wall[0],wall[1],wall[2],.23);
    if(partner && (Math.abs(partner.x)>4.65 || Math.abs(playerX)>4.65))
      this.include(partner.x,1.4,partner.z,.3);
    const pull=Math.max(vertical,(this.left-this.right)*.5/this.slope);
    const pan=Math.max(this.left-pull*this.slope,Math.min(0,this.right+pull*this.slope));
    this.pull+=(pull-this.pull)*-Math.expm1(-dt*(pull>this.pull?12:2.5));
    this.pan+=(pan-this.pan)*-Math.expm1(-dt*9);
    // Fast cross-court shots can overtake a damped camera. Only the ball
    // has a hard screen constraint, applied inside the last few pixels.
    this.pull=Math.max(this.pull,vertical);
    const span=(bd+this.pull)*tan*camera.aspect*.96;
    this.pan=Math.max(bx-span,Math.min(bx+span,this.pan));
    camera.position.add(this.local.set(this.pan,0,this.pull).applyQuaternion(camera.quaternion));
  }
}
